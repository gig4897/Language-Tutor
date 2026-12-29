// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adaptAuthResponse } from './app';
import { isExposedAuthRoute } from './auth';
import { poolConfigFromUrl } from './db';
import { ConfigError, SOCKET_IP_HEADER, readConfig } from './env';
import type { AppEnv } from './env';
import { readFileSync } from 'node:fs';
import { isLocalPeer, nodeFetch } from './node';
import { listenAddress, startupNotes } from './startup';

const base: AppEnv = {
  DATABASE_URL: 'postgres://u:p@localhost/db',
  BETTER_AUTH_SECRET: 'x'.repeat(40),
  APP_ORIGIN: 'https://app.example',
};

describe('readConfig', () => {
  it('reads every address the app is opened at, in order, without duplicates', () => {
    const config = readConfig({
      ...base,
      APP_ORIGIN:
        'https://box.tail1234.ts.net/, http://192.168.1.20:8080 ,http://localhost:8080,https://box.tail1234.ts.net',
    });
    expect(config.origins).toEqual([
      'https://box.tail1234.ts.net',
      'http://192.168.1.20:8080',
      'http://localhost:8080',
    ]);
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
    // Rate limiting cannot be switched off in production.
    expect(readConfig({ ...base, NODE_ENV: 'production', DISABLE_RATE_LIMIT: '1' }).rateLimit).toBe(
      true,
    );
    expect(readConfig({ ...base, DISABLE_RATE_LIMIT: '1' }).rateLimit).toBe(false);
    expect(readConfig(base).rateLimit).toBe(true);
    // A home server on a LAN address is a legitimate production setup.
    expect(
      readConfig({ ...base, NODE_ENV: 'production', APP_ORIGIN: 'http://192.168.1.20:8080' })
        .origins,
    ).toHaveLength(1);
  });

  it('allows only the first account unless sign-up is switched on or off explicitly', () => {
    expect(readConfig(base).signup).toBe('first');
    expect(readConfig({ ...base, ALLOW_SIGNUP: '' }).signup).toBe('first');
    expect(readConfig({ ...base, ALLOW_SIGNUP: '  ' }).signup).toBe('first');
    for (const on of ['true', '1', 'yes', 'on', ' TRUE ']) {
      expect(readConfig({ ...base, ALLOW_SIGNUP: on }).signup, on).toBe('open');
    }
    for (const off of ['false', '0', 'no', 'off', ' FALSE ']) {
      expect(readConfig({ ...base, ALLOW_SIGNUP: off }).signup, off).toBe('closed');
    }
  });

  it('refuses to start on a sign-up setting it does not recognise, rather than guess', () => {
    for (const typo of ['disabled', 'closed', 'none', 'flase', 'ture', 'enable']) {
      expect(() => readConfig({ ...base, ALLOW_SIGNUP: typo }), typo).toThrow(ConfigError);
      expect(() => readConfig({ ...base, ALLOW_SIGNUP: typo }), typo).toThrow(
        /ALLOW_SIGNUP must be "true" or "false".*not "/,
      );
    }
  });

  it('reads the pass-through limits, which can only be tightened', () => {
    const defaults = readConfig(base);
    expect(defaults.upstreamMaxConcurrent).toBe(4);
    expect(defaults.upstreamIdleMs).toBe(120_000);
    expect(defaults.upstreamMaxBodyBytes).toBe(32 * 1024 * 1024);

    const tight = readConfig({
      ...base,
      UPSTREAM_MAX_CONCURRENT: '1',
      UPSTREAM_IDLE_SECONDS: '20',
      UPSTREAM_MAX_BODY_MB: '4',
    });
    expect(tight.upstreamMaxConcurrent).toBe(1);
    expect(tight.upstreamIdleMs).toBe(20_000);
    expect(tight.upstreamMaxBodyBytes).toBe(4 * 1024 * 1024);

    const loose = readConfig({
      ...base,
      UPSTREAM_IDLE_SECONDS: '9999',
      UPSTREAM_MAX_BODY_MB: '500',
    });
    expect(loose.upstreamIdleMs).toBe(300_000);
    expect(loose.upstreamMaxBodyBytes).toBe(32 * 1024 * 1024);
    expect(() => readConfig({ ...base, UPSTREAM_MAX_CONCURRENT: '0' })).toThrow(ConfigError);
  });

  it('keeps HSTS off unless asked for', () => {
    expect(readConfig(base).hsts).toBe(false);
    expect(readConfig({ ...base, HSTS: '1' }).hsts).toBe(true);
  });

  it('reads the model and speech servers, with or without a trailing /v1', () => {
    expect(readConfig(base).model).toBeUndefined();
    expect(
      readConfig({ ...base, MODEL_UPSTREAM: 'http://host.docker.internal:11434' }).model,
    ).toEqual({
      origin: 'http://host.docker.internal:11434',
      basePath: '',
      key: undefined,
    });
    expect(
      readConfig({
        ...base,
        MODEL_UPSTREAM: ' http://localhost:1234/v1/ ',
        MODEL_UPSTREAM_KEY: ' sk-local ',
      }).model,
    ).toEqual({
      origin: 'http://localhost:1234',
      basePath: '',
      key: 'sk-local',
    });
    expect(
      readConfig({ ...base, SPEECH_UPSTREAM: 'https://speech.internal/openai/v1' }).speech,
    ).toEqual({
      origin: 'https://speech.internal',
      basePath: '/openai',
      key: undefined,
    });
  });

  it('rejects upstream addresses that are not a plain http(s) server', () => {
    for (const bad of [
      'localhost:11434',
      'ftp://host/models',
      'http://user:pass@host:11434',
      'http://host:11434/?x=1',
      'file:///etc/passwd',
    ]) {
      expect(() => readConfig({ ...base, MODEL_UPSTREAM: bad }), bad).toThrow(ConfigError);
    }
  });

  it('caps the upstream timeout at what the HTTP client allows', () => {
    expect(readConfig(base).upstreamTimeoutMs).toBe(300_000);
    expect(readConfig({ ...base, UPSTREAM_TIMEOUT_SECONDS: '30' }).upstreamTimeoutMs).toBe(30_000);
    expect(readConfig({ ...base, UPSTREAM_TIMEOUT_SECONDS: '3600' }).upstreamTimeoutMs).toBe(
      300_000,
    );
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
    expect(prod.error.message).toBe('Something went wrong on this server.');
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
  const seenBy = async (
    clientIpHeader: string | undefined,
    peer: string | undefined,
    headers: Record<string, string>,
  ) => {
    let seen: Headers | undefined;
    await nodeFetch((req) => {
      seen = req.headers;
      return new Response('ok');
    }, clientIpHeader)(new Request('http://x/api/health', { headers }), socket(peer));
    return seen!;
  };

  it('stamps the socket address, replacing a forged header', async () => {
    expect(
      (await seenBy(undefined, '203.0.113.9', { [SOCKET_IP_HEADER]: '1.2.3.4' })).get(
        SOCKET_IP_HEADER,
      ),
    ).toBe('203.0.113.9');
    expect(
      (await seenBy(undefined, undefined, { [SOCKET_IP_HEADER]: '1.2.3.4' })).get(SOCKET_IP_HEADER),
    ).toBeNull();
  });

  it('believes the proxy header only from a proxy on this machine or a private network', async () => {
    for (const proxy of [
      '127.0.0.1',
      '::1',
      '::ffff:127.0.0.1',
      '10.0.0.5',
      '172.18.0.1',
      '192.168.1.1',
      'fd12:3456::1',
    ]) {
      expect(
        (await seenBy('X-Real-IP', proxy, { 'x-real-ip': '198.51.100.7' })).get('x-real-ip'),
        proxy,
      ).toBe('198.51.100.7');
    }
    // Anyone else connecting directly cannot pick their own address: theirs is the connection's.
    for (const direct of [
      '203.0.113.9',
      '100.101.102.103',
      '172.32.0.1',
      '2001:db8::1',
      '::ffff:8.8.8.8',
    ]) {
      expect(
        (await seenBy('X-Real-IP', direct, { 'x-real-ip': '198.51.100.7' })).get('x-real-ip'),
        direct,
      ).toBe(direct);
    }
    // A local proxy that did not set the header: fall back to the connection as well.
    expect((await seenBy('x-real-ip', '127.0.0.1', {})).get('x-real-ip')).toBe('127.0.0.1');
  });

  it('classifies peers', () => {
    for (const local of [
      '127.0.0.1',
      '127.8.9.1',
      '::1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.0.9',
      '::ffff:10.0.0.1',
      'fc00::1',
      'FD00::1',
    ]) {
      expect(isLocalPeer(local), local).toBe(true);
    }
    for (const remote of [
      undefined,
      '',
      '8.8.8.8',
      '100.64.0.1',
      '172.15.0.1',
      '172.32.0.1',
      '192.169.0.1',
      '169.254.1.1',
      '2001:db8::1',
      'fe80::1',
      'not-an-ip',
      '1270.0.0.1',
    ]) {
      expect(isLocalPeer(remote), String(remote)).toBe(false);
    }
  });

  it('keeps the request body intact', async () => {
    let body = '';
    const fetch = nodeFetch(async (req) => {
      body = await req.text();
      return new Response('ok');
    });
    await fetch(
      new Request('http://x/api/sync', { method: 'POST', body: '{"push":[]}' }),
      socket('203.0.113.9'),
    );
    expect(body).toBe('{"push":[]}');
  });
});

describe('start-up', () => {
  it('listens on this computer only unless told otherwise', () => {
    expect(listenAddress({})).toEqual({ port: 8080, hostname: '127.0.0.1' });
    expect(listenAddress({ PORT: '', HOST: ' ' })).toEqual({ port: 8080, hostname: '127.0.0.1' });
    expect(listenAddress({ PORT: '9000', HOST: '0.0.0.0' })).toEqual({
      port: 9000,
      hostname: '0.0.0.0',
    });
    expect(() => listenAddress({ PORT: 'http' })).toThrow(ConfigError);
    expect(() => listenAddress({ PORT: '70000' })).toThrow(ConfigError);
  });

  it('the container image and compose file say explicitly what they need', () => {
    const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
    const compose = readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8');
    expect(dockerfile).toMatch(/HOST=0\.0\.0\.0/);
    expect(compose).toMatch(/HOST: 0\.0\.0\.0/);
    // Published to this computer only, and sign-up not opened by default.
    expect(compose).toContain('${BIND:-127.0.0.1}');
    expect(compose).toContain('ALLOW_SIGNUP: ${ALLOW_SIGNUP:-}');
    expect(compose).not.toMatch(/ALLOW_SIGNUP:-true/);
  });

  it('says at start who can sign up, and warns about plain http and wide listening', () => {
    const notes = (env: Partial<AppEnv>, host = '127.0.0.1') =>
      startupNotes(readConfig({ ...base, ...env }), host).join('\n');

    expect(notes({})).toMatch(/sign-up: the first account only.*ALLOW_SIGNUP=true/);
    expect(notes({ ALLOW_SIGNUP: 'true' })).toMatch(/sign-up: OPEN to anyone/);
    expect(notes({ ALLOW_SIGNUP: 'false' })).toMatch(/sign-up: closed/);

    expect(notes({})).not.toMatch(/warning|reachable from other machines/);
    expect(notes({ APP_ORIGIN: 'https://box.ts.net,http://localhost:8080' })).not.toMatch(
      /warning/,
    );
    const lan = notes({ APP_ORIGIN: 'https://box.ts.net,http://192.168.1.20:8080' });
    expect(lan).toMatch(/warning: http:\/\/192\.168\.1\.20:8080 is plain http/);
    expect(lan).toMatch(/sign-in sessions cross that network unencrypted/);
    expect(notes({}, '0.0.0.0')).toMatch(/listening on 0\.0\.0\.0: reachable from other machines/);
  });
});
