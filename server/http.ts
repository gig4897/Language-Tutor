/** Small HTTP building blocks for the API: one error shape, security headers, the Origin guard. */
import type { Context, MiddlewareHandler } from 'hono';
import type { Config } from './env';

export type ErrorCode =
  | 'unauthorized'
  | 'bad_origin'
  | 'invalid_request'
  | 'invalid_cursor'
  | 'invalid_event'
  | 'payload_too_large'
  | 'quota_exceeded'
  | 'account_mismatch'
  | 'reauth_required'
  | 'rate_limited'
  | 'not_found'
  | 'not_configured'
  | 'signup_closed'
  | 'too_many_requests'
  | 'upstream_unreachable'
  | 'upstream_timeout'
  | 'upstream_redirect'
  | 'upstream_rejected'
  | 'internal';

/** An error with a status and a stable code. The message is safe to show to a learner. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | (string & {}),
    message: string,
  ) {
    super(message);
  }
}

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  headers?: Headers,
): Response {
  const out = new Headers(headers);
  out.set('content-type', 'application/json');
  out.delete('content-length');
  return new Response(JSON.stringify(errorBody(code, message)), { status, headers: out });
}

/**
 * Headers for API responses. The API serves JSON only, so the policy can be as tight as it gets:
 * nothing may be loaded, framed or cached.
 */
export function securityHeaders(config: Config): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header('Cache-Control', 'no-store');
    // Opt-in: HSTS covers a whole hostname, and a self-hosted machine's name is often shared
    // with other services that are only reachable over plain http.
    if (config.hsts) c.header('Strict-Transport-Security', 'max-age=31536000');
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF guard. Session cookies are SameSite=Lax already; on top of that every state-changing
 * request must name an origin listed in APP_ORIGIN. Browsers always send Origin on such
 * requests, so a missing header means a non-browser client, which has to state it explicitly.
 */
export function originGuard(
  config: Config,
  log: (line: string) => void = () => {},
): MiddlewareHandler {
  const reported = new Set<string>();
  return async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header('origin');
      if (
        !origin ||
        !config.origins.includes(origin) ||
        c.req.header('sec-fetch-site') === 'cross-site'
      ) {
        // The usual cause on a new self-hosted server: the app was opened at an address that is
        // not in APP_ORIGIN yet. Say so once per address, where the person running it will look.
        if (
          origin &&
          !config.origins.includes(origin) &&
          reported.size < 20 &&
          !reported.has(origin)
        ) {
          reported.add(origin);
          log(
            `refused a request from ${JSON.stringify(origin)}: add it to APP_ORIGIN if people should use the app at that address`,
          );
        }
        throw new ApiError(
          403,
          'bad_origin',
          'This server does not accept requests from this address. Add it to APP_ORIGIN.',
        );
      }
    }
    await next();
  };
}

/** Read a JSON body that is allowed to be absent. Size is already capped by bodyLimit. */
export async function readJson(c: Context): Promise<unknown> {
  const text = await c.req.text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'invalid_request', 'The request body is not valid JSON.');
  }
}
