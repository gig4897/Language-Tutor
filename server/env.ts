/**
 * Server configuration. Everything the API needs comes in through one plain object so the same
 * app runs on Netlify Functions, plain Node and in tests without touching process.env itself.
 */

export interface AppEnv {
  /** Postgres connection string. Use Neon's pooled URL (with sslmode=require) in production. */
  DATABASE_URL: string;
  /** 32+ random bytes; signs session cookies. */
  BETTER_AUTH_SECRET: string;
  /**
   * Public origin of the app, e.g. https://example.netlify.app. May be a comma-separated list
   * (deploy previews, a custom domain); the first entry is the canonical one.
   */
  APP_ORIGIN: string;
  NODE_ENV?: string;
  /**
   * Request header that carries the real client IP and that clients cannot forge: set by the
   * hosting platform or by your own reverse proxy. Used only for sign-in rate limiting.
   */
  CLIENT_IP_HEADER?: string;
  /** Per-account storage limits for synced events. */
  SYNC_QUOTA_EVENTS?: string;
  SYNC_QUOTA_BYTES?: string;
  /** Size of the Postgres pool (default 3 — serverless friendly). */
  DB_POOL_MAX?: string;
  /** Development and tests only; ignored when NODE_ENV is production. */
  DISABLE_RATE_LIMIT?: string;
}

export interface Config {
  databaseUrl: string;
  secret: string;
  /** Allowed origins, canonical first. */
  origins: string[];
  production: boolean;
  /** True when the canonical origin is https: cookies get Secure, responses get HSTS. */
  secure: boolean;
  clientIpHeader: string;
  quotaEvents: number;
  quotaBytes: number;
  poolMax: number;
  rateLimit: boolean;
}

/** Header the Node entrypoints fill in from the socket address when no proxy header is configured. */
export const SOCKET_IP_HEADER = 'x-socket-ip';

export const DEFAULT_QUOTA_EVENTS = 1_000_000;
export const DEFAULT_QUOTA_BYTES = 256 * 1024 * 1024;

export class ConfigError extends Error {}

function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0)
    throw new ConfigError(`${name} must be a positive integer`);
  return n;
}

function parseOrigins(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new ConfigError('APP_ORIGIN must be a list of origins such as https://example.com');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new ConfigError('APP_ORIGIN must use http or https');
    }
    if (!out.includes(url.origin)) out.push(url.origin);
  }
  if (out.length === 0) throw new ConfigError('APP_ORIGIN is required');
  return out;
}

export function readConfig(env: AppEnv): Config {
  if (!env.DATABASE_URL) throw new ConfigError('DATABASE_URL is required');
  if (!env.BETTER_AUTH_SECRET) throw new ConfigError('BETTER_AUTH_SECRET is required');
  const production = env.NODE_ENV === 'production';
  if (production && env.BETTER_AUTH_SECRET.length < 32) {
    throw new ConfigError('BETTER_AUTH_SECRET must be at least 32 characters in production');
  }
  const origins = parseOrigins(env.APP_ORIGIN);
  const secure = origins[0]!.startsWith('https://');
  if (production && !secure) throw new ConfigError('APP_ORIGIN must be https in production');
  return {
    databaseUrl: env.DATABASE_URL,
    secret: env.BETTER_AUTH_SECRET,
    origins,
    production,
    secure,
    clientIpHeader: (env.CLIENT_IP_HEADER || SOCKET_IP_HEADER).toLowerCase(),
    quotaEvents: positiveInt(env.SYNC_QUOTA_EVENTS, DEFAULT_QUOTA_EVENTS, 'SYNC_QUOTA_EVENTS'),
    quotaBytes: positiveInt(env.SYNC_QUOTA_BYTES, DEFAULT_QUOTA_BYTES, 'SYNC_QUOTA_BYTES'),
    poolMax: positiveInt(env.DB_POOL_MAX, 3, 'DB_POOL_MAX'),
    rateLimit: production || !isTruthy(env.DISABLE_RATE_LIMIT),
  };
}

function isTruthy(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

/** Pick the variables the app reads out of a process environment. */
export function envFromProcess(source: Record<string, string | undefined>): AppEnv {
  return {
    DATABASE_URL: source.DATABASE_URL ?? '',
    BETTER_AUTH_SECRET: source.BETTER_AUTH_SECRET ?? '',
    APP_ORIGIN: source.APP_ORIGIN ?? '',
    NODE_ENV: source.NODE_ENV,
    CLIENT_IP_HEADER: source.CLIENT_IP_HEADER,
    SYNC_QUOTA_EVENTS: source.SYNC_QUOTA_EVENTS,
    SYNC_QUOTA_BYTES: source.SYNC_QUOTA_BYTES,
    DB_POOL_MAX: source.DB_POOL_MAX,
    DISABLE_RATE_LIMIT: source.DISABLE_RATE_LIMIT,
  };
}
