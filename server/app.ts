/**
 * The API as a standard `Request → Response` app, mounted under /api:
 *
 *   GET    /api/health     what this server offers (the app asks at start-up)
 *   /api/auth/*            Better Auth (email + password, cookie sessions)
 *   POST   /api/sync       push + pull the learner's event log (see src/contracts/sync-protocol.ts)
 *   DELETE /api/account    delete the account, its sessions and every event it owns
 *   /api/model/v1/*        pass-through to the household's model server (MODEL_UPSTREAM)
 *   /api/speech/v1/*       pass-through to a self-hosted speech server (SPEECH_UPSTREAM)
 *
 * The project runs no central service: this is the server a learner or household runs for
 * themselves (selfhost.ts). The same app also runs under dev.ts and as a serverless function.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { Context } from 'hono';
import type { Pool } from 'pg';
import { ACCOUNT_HEADER, SYNC_MAX_BODY_BYTES } from '../src/data/wire';
import { createAuthSet, isExposedAuthRoute } from './auth';
import type { Auth } from './auth';
import { createIdleGuard, createPool } from './db';
import type { Mailer } from './email';
import { readConfig } from './env';
import type { AppEnv, Config } from './env';
import { ApiError, errorResponse, originGuard, readJson, securityHeaders } from './http';
import { UPSTREAM_MAX_BODY_BYTES, createPassThrough } from './proxy';
import { sync } from './sync';

export interface AppDeps {
  /** Reuse an existing pool (tests). By default one is created from DATABASE_URL. */
  pool?: Pool;
  /** See ./email.ts — the seam for email verification and password reset. */
  mailer?: Mailer;
  /** Silence request-error and auth logging (tests). */
  quiet?: boolean;
  /** How the pass-through reaches its upstream (tests). */
  fetch?: typeof fetch;
}

const AUTH_BASE = '/api/auth';
/** Sign-in and friends carry a few short strings. */
const SMALL_BODY_BYTES = 16 * 1024;

const tooLarge = () => {
  throw new ApiError(413, 'payload_too_large', 'That request is too large.');
};

export function createApp(env: AppEnv, deps: AppDeps = {}) {
  const config = readConfig(env);
  const pool = deps.pool ?? createPool(config.databaseUrl, config.poolMax);
  const auth = createAuthSet(config, { pool, mailer: deps.mailer, quiet: deps.quiet });
  const hasMailer = Boolean(deps.mailer);
  const log = deps.quiet ? () => {} : (line: string) => console.warn(`[api] ${line}`);

  const app = new Hono();
  const wakePool = createIdleGuard();

  app.use('/api/*', securityHeaders(config));
  app.use('/api/*', originGuard(config, log));

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      sync: true,
      model: Boolean(config.model),
      speech: Boolean(config.speech),
      signup: config.allowSignup,
      version: config.version,
    }),
  );

  // Everything below talks to Postgres.
  app.use('/api/*', async (_c, next) => {
    await wakePool();
    try {
      await next();
    } finally {
      wakePool.touch();
    }
  });

  app.on(
    ['GET', 'POST'],
    `${AUTH_BASE}/*`,
    bodyLimit({ maxSize: SMALL_BODY_BYTES, onError: tooLarge }),
    async (c) => {
      const path = new URL(c.req.url).pathname.slice(AUTH_BASE.length);
      if (!isExposedAuthRoute(c.req.method, path, hasMailer))
        throw new ApiError(404, 'not_found', 'Not found.');
      return adaptAuthResponse(await auth.pick(c.req.raw).handler(c.req.raw), config);
    },
  );

  app.post(
    '/api/sync',
    bodyLimit({ maxSize: SYNC_MAX_BODY_BYTES, onError: tooLarge }),
    async (c) => {
      const user = await requireUser(auth.pick(c.req.raw), c);
      // The client says which account it believes it is syncing. If the cookie now belongs to
      // someone else (a sign-in raced the request), refuse rather than mix two learners' logs.
      const expected = c.req.header(ACCOUNT_HEADER);
      if (expected && expected !== user.id) {
        throw new ApiError(
          409,
          'account_mismatch',
          'This device is signed in to a different account.',
        );
      }
      const body = await readJson(c);
      return c.json(await sync(pool, user.id, body, config));
    },
  );

  app.delete(
    '/api/account',
    bodyLimit({ maxSize: SMALL_BODY_BYTES, onError: tooLarge }),
    async (c) => {
      const instance = auth.pick(c.req.raw);
      await requireUser(instance, c);
      const body = await readJson(c);
      const password =
        isRecord(body) && typeof body.password === 'string' && body.password
          ? body.password
          : undefined;
      // Better Auth checks the password (or that the sign-in is recent), deletes the user in one
      // transaction and expires the cookies. Foreign keys cascade to sessions, events and usage.
      let res: Response;
      try {
        res = await instance.api.deleteUser({
          headers: c.req.raw.headers,
          body: { password },
          asResponse: true,
        });
      } catch (err) {
        res = responseFromAuthError(err);
      }
      const adapted = await adaptAuthResponse(res, config);
      if (adapted.status === 400 && (await errorCode(adapted)) === 'session_expired') {
        throw new ApiError(403, 'reauth_required', 'Enter your password to delete your account.');
      }
      if (!adapted.ok) return adapted;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: jsonHeaders(adapted.headers),
      });
    },
  );

  for (const [mount, upstream, label] of [
    ['/api/model', config.model, 'model'],
    ['/api/speech', config.speech, 'speech'],
  ] as const) {
    const forward = upstream
      ? createPassThrough({
          upstream,
          label,
          timeoutMs: config.upstreamTimeoutMs,
          fetch: deps.fetch,
        })
      : null;
    app.on(
      ['GET', 'POST'],
      `${mount}/*`,
      bodyLimit({ maxSize: UPSTREAM_MAX_BODY_BYTES, onError: tooLarge }),
      async (c) => {
        if (!forward)
          throw new ApiError(
            404,
            'not_configured',
            `This server has no ${label} server connected.`,
          );
        await requireUser(auth.pick(c.req.raw), c);
        return forward(c.req.raw, new URL(c.req.url).pathname.slice(mount.length));
      },
    );
  }

  app.notFound(() => errorResponse(404, 'not_found', 'Not found.'));

  app.onError((err) => {
    if (err instanceof ApiError) return errorResponse(err.status, err.code, err.message);
    if (err instanceof HTTPException)
      return errorResponse(err.status, 'invalid_request', 'The request could not be handled.');
    if (!deps.quiet)
      console.error('[api] unhandled error:', config.production ? describe(err) : err);
    // Never a stack trace, and in production never the underlying message either.
    const message = config.production
      ? 'Something went wrong on this server.'
      : `Internal error: ${describe(err)}`;
    return errorResponse(500, 'internal', message);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;

async function requireUser(auth: Auth, c: Context): Promise<{ id: string }> {
  const { headers, response: session } = await auth.api.getSession({
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  if (!session?.user?.id) throw new ApiError(401, 'unauthorized', 'Sign in to continue.');
  // Once a day Better Auth extends an active session. Pass the renewed cookie on, so a learner
  // who keeps using the app is never signed out just because the original cookie ran its course.
  for (const cookie of headers?.getSetCookie() ?? [])
    c.header('set-cookie', cookie, { append: true });
  return { id: session.user.id };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describe(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}

function jsonHeaders(from: Headers): Headers {
  const headers = new Headers(from);
  headers.set('content-type', 'application/json');
  headers.delete('content-length');
  return headers;
}

async function errorCode(res: Response): Promise<string | undefined> {
  const body: unknown = await res
    .clone()
    .json()
    .catch(() => undefined);
  return isRecord(body) && isRecord(body.error) && typeof body.error.code === 'string'
    ? body.error.code
    : undefined;
}

/** Better Auth throws APIError from server-side calls; turn one into the response it stands for. */
function responseFromAuthError(err: unknown): Response {
  if (
    isRecord(err) &&
    typeof err.statusCode === 'number' &&
    err.statusCode >= 400 &&
    err.statusCode < 600
  ) {
    const body = isRecord(err.body) ? err.body : {};
    const headers = err.headers instanceof Headers ? new Headers(err.headers) : new Headers();
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify(body), { status: err.statusCode, headers });
  }
  throw err;
}

const STATUS_CODES: Record<number, string> = {
  400: 'invalid_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  413: 'payload_too_large',
  422: 'invalid_request',
  429: 'rate_limited',
};

/**
 * Bring Better Auth's JSON responses in line with the rest of the API:
 *  - errors become `{ error: { code, message } }` (code is Better Auth's own, lower-cased);
 *  - the raw session token is removed from success bodies — the HttpOnly cookie is the only
 *    place the session lives, so page script never holds it.
 */
export async function adaptAuthResponse(
  res: Response,
  config: Pick<Config, 'production'>,
): Promise<Response> {
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
    if (res.status >= 400)
      return errorResponse(
        res.status,
        STATUS_CODES[res.status] ?? 'internal',
        'The request could not be handled.',
        stripBodyHeaders(res.headers),
      );
    return res;
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const headers = jsonHeaders(res.headers);

  if (res.status >= 400) {
    const raw = isRecord(body) ? body : {};
    let code =
      typeof raw.code === 'string' && raw.code
        ? raw.code.toLowerCase()
        : (STATUS_CODES[res.status] ?? 'internal');
    let message =
      typeof raw.message === 'string' && raw.message
        ? raw.message
        : 'The request could not be handled.';
    if (res.status === 429) {
      code = 'rate_limited';
      message = 'Too many attempts. Wait a moment and try again.';
      const retry = res.headers.get('x-retry-after');
      if (retry) headers.set('retry-after', retry);
    }
    if (res.status >= 500 && config.production) message = 'Something went wrong on this server.';
    return new Response(JSON.stringify({ error: { code, message } }), {
      status: res.status,
      headers,
    });
  }

  if (isRecord(body)) {
    delete body.token;
    if (isRecord(body.session)) delete body.session.token;
  }
  return new Response(JSON.stringify(body), { status: res.status, headers });
}

function stripBodyHeaders(from: Headers): Headers {
  const headers = new Headers(from);
  headers.delete('content-type');
  headers.delete('content-length');
  return headers;
}
