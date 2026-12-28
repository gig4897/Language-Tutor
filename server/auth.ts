/**
 * Better Auth configuration: email + password, sessions stored in Postgres, first-party cookies.
 *
 * `authOptions` is shared by the running app and the migration runner so the tables the runner
 * creates are always the ones the app expects.
 */
import { createHmac } from 'node:crypto';
import { betterAuth } from 'better-auth';
import type { BetterAuthOptions } from 'better-auth';
import type { Pool } from 'pg';
import type { Config } from './env';
import type { Mailer } from './email';
import { mailOptions } from './email';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

const DAY = 60 * 60 * 24;

export interface AuthDeps {
  pool: Pool;
  /** When a mail provider is configured, verification and password-reset mails go through it. */
  mailer?: Mailer;
  /** Silence Better Auth's own logging (tests). */
  quiet?: boolean;
}

export const COOKIE_PREFIX = 'lt';
/** Name of the session cookie on an https origin; over plain http the `__Secure-` prefix is absent. */
const SECURE_SESSION_COOKIE = `__Secure-${COOKIE_PREFIX}.session_token`;

const isHttps = (origin: string) => origin.startsWith('https://');

/** A cookie-signing key for one scheme, derived from the server's secret. */
function schemeSecret(secret: string, scheme: string): string {
  return createHmac('sha256', secret).update(`session-cookies:${scheme}`).digest('base64url');
}

/**
 * @param baseOrigin the origin this instance answers for. Its scheme decides whether cookies are
 *   marked Secure (see `createAuthSet`).
 */
export function authOptions(
  config: Config,
  deps: AuthDeps,
  baseOrigin: string = config.origins[0]!,
) {
  const mail = deps.mailer ? mailOptions(deps.mailer) : null;
  const secure = isHttps(baseOrigin);
  return {
    appName: 'Language Tutor',
    baseURL: baseOrigin,
    basePath: '/api/auth',
    // Each scheme signs its cookies with its own key, so a session cookie issued over plain
    // http (where the network can read it) is not accepted on the https address, or vice versa.
    secret: secure ? config.secret : schemeSecret(config.secret, 'http'),
    database: deps.pool,
    trustedOrigins: config.origins,

    emailAndPassword: {
      enabled: true,
      // Closed outright here; the first-account rule is enforced per request (./signup.ts).
      disableSignUp: config.signup === 'closed',
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      autoSignIn: true,
      // SEAM: with a mailer this can become `true` so nobody can register an address they do not own.
      requireEmailVerification: false,
      revokeSessionsOnPasswordReset: true,
      ...mail?.emailAndPassword,
    },
    ...(mail ? { emailVerification: mail.emailVerification } : {}),

    user: {
      // Used server-side by DELETE /api/account; the public /delete-user route is not exposed.
      deleteUser: { enabled: true },
    },

    session: {
      expiresIn: 30 * DAY,
      updateAge: DAY,
      // Deleting the account needs a password or a sign-in from the last day.
      freshAge: DAY,
      cookieCache: { enabled: false },
    },

    rateLimit: {
      enabled: config.rateLimit,
      // Kept in Postgres so the limit holds across restarts and across processes.
      storage: 'database',
      window: 60,
      max: 100,
      // Per address, and only a flood guard: behind Tailscale Serve or Docker's NAT the whole
      // household shares one address, so a tight limit here would let one device lock everyone
      // out. Guessing is stopped per account instead (./lockout.ts).
      customRules: {
        '/sign-in/email': { window: 60, max: 30 },
        '/sign-up/email': { window: 60, max: 10 },
        '/change-password': { window: 60, max: 10 },
      },
    },

    advanced: {
      cookiePrefix: COOKIE_PREFIX,
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure, path: '/' },
      // Better Auth relaxes both under NODE_ENV=test; we want them on everywhere.
      disableCSRFCheck: false,
      disableOriginCheck: false,
      ipAddress: { ipAddressHeaders: [config.clientIpHeader] },
    },

    telemetry: { enabled: false },
    logger: deps.quiet ? { disabled: true } : { level: config.production ? 'error' : 'warn' },
  } satisfies BetterAuthOptions;
}

export type Auth = ReturnType<typeof createAuth>;

export function createAuth(config: Config, deps: AuthDeps, baseOrigin?: string) {
  return betterAuth(authOptions(config, deps, baseOrigin));
}

export interface AuthSet {
  /** The instance that matches how this request reached the server. */
  pick(request: Request): Auth;
}

/**
 * A self-hosted server is often reached at several addresses at once: an https tailnet name, a
 * plain-http LAN address, localhost. A browser only keeps a `Secure` cookie on https (and drops
 * the `__Secure-` name elsewhere), so one cookie policy cannot serve both. There is therefore one
 * Better Auth instance per scheme in APP_ORIGIN — same database, same accounts — and each
 * request is handled by the one for the scheme it came in on.
 *
 * The two sign their cookies with different keys. A cookie issued over plain http can be read
 * by anyone on that network; it must not open the https address as well. So a session is bound
 * to the scheme it was created on: presented to the other instance, its signature is wrong.
 */
export function createAuthSet(config: Config, deps: AuthDeps): AuthSet {
  const httpsOrigins = config.origins.filter(isHttps);
  const httpOrigins = config.origins.filter((origin) => !isHttps(origin));
  const secure = httpsOrigins[0] ? createAuth(config, deps, httpsOrigins[0]) : undefined;
  const plain = httpOrigins[0] ? createAuth(config, deps, httpOrigins[0]) : undefined;
  const fallback = (isHttps(config.origins[0]!) ? secure : plain)!;
  const hostsOf = (origins: string[]) => new Set(origins.map((origin) => new URL(origin).host));
  const httpsHosts = hostsOf(httpsOrigins);
  const httpHosts = hostsOf(httpOrigins);

  return {
    pick(request) {
      if (!secure || !plain) return fallback;
      // 1. The Origin header, when the browser sent one we allow (every state-changing request).
      const origin = request.headers.get('origin');
      if (origin && config.origins.includes(origin)) return isHttps(origin) ? secure : plain;
      // 2. A same-origin GET carries no Origin. If the request is recognisably https — a proxy
      //    says so, or it is addressed to a name that is only listed as https — it gets the
      //    https instance whatever cookies it carries, so an http cookie is worthless there.
      const host = request.headers.get('host') ?? '';
      const addressedToHttps = httpsHosts.has(host) && !httpHosts.has(host);
      if (request.headers.get('x-forwarded-proto') === 'https' || addressedToHttps) return secure;
      // 3. Otherwise the session cookie tells: a browser only ever sends the `__Secure-` one
      //    over https. (Not the Host header first: a proxy may have rewritten it.)
      const cookies = request.headers.get('cookie') ?? '';
      if (cookies.includes(`${SECURE_SESSION_COOKIE}=`)) return secure;
      if (cookies.includes(`${COOKIE_PREFIX}.session_token=`)) return plain;
      // 4. No cookie yet: go by the Host the request was addressed to.
      return httpHosts.has(host) ? plain : fallback;
    },
  };
}

/**
 * The Better Auth routes this API exposes. Everything else under /api/auth answers 404, so a
 * library upgrade cannot silently add a public endpoint.
 */
const BASE_ROUTES = new Set([
  'POST /sign-up/email',
  'POST /sign-in/email',
  'POST /sign-out',
  'GET /get-session',
  // With `revokeOtherSessions: true` in the body this also signs every other device out.
  'POST /change-password',
]);

/** Routes that only make sense once mail can be sent. */
const MAIL_ROUTES = new Set([
  'POST /request-password-reset',
  'POST /reset-password',
  'POST /send-verification-email',
  'GET /verify-email',
]);

export function isExposedAuthRoute(method: string, path: string, hasMailer: boolean): boolean {
  const key = `${method} ${path}`;
  if (BASE_ROUTES.has(key)) return true;
  if (!hasMailer) return false;
  return MAIL_ROUTES.has(key) || (method === 'GET' && /^\/reset-password\/[^/]+$/.test(path));
}
