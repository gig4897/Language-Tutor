/**
 * Better Auth configuration: email + password, sessions stored in Postgres, first-party cookies.
 *
 * `authOptions` is shared by the running app and the migration runner so the tables the runner
 * creates are always the ones the app expects.
 */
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

export function authOptions(config: Config, deps: AuthDeps) {
  const mail = deps.mailer ? mailOptions(deps.mailer) : null;
  return {
    appName: 'Language Tutor',
    baseURL: config.origins[0],
    basePath: '/api/auth',
    secret: config.secret,
    database: deps.pool,
    trustedOrigins: config.origins,

    emailAndPassword: {
      enabled: true,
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
      // Function instances share no memory, so counters live in Postgres.
      storage: 'database',
      window: 60,
      max: 100,
    },

    advanced: {
      cookiePrefix: 'lt',
      useSecureCookies: config.secure,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.secure,
        path: '/',
      },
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

export function createAuth(config: Config, deps: AuthDeps) {
  return betterAuth(authOptions(config, deps));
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
