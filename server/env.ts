/**
 * Server configuration. Everything the API needs comes in through one plain object so the same
 * app runs as a self-hosted Node server, as a serverless function and in tests without touching
 * process.env itself.
 */
import pkg from '../package.json' with { type: 'json' };

export interface AppEnv {
  /** Postgres connection string. */
  DATABASE_URL: string;
  /** 32+ random characters; signs session cookies. */
  BETTER_AUTH_SECRET: string;
  /**
   * Every address people open the app at, comma-separated — e.g.
   * `https://box.tail1234.ts.net, http://192.168.1.20:8080, http://localhost:8080`.
   * Requests that change anything are only accepted from these origins.
   */
  APP_ORIGIN: string;
  NODE_ENV?: string;
  /** `false` closes sign-ups once a household has its accounts. Default: open. */
  ALLOW_SIGNUP?: string;
  /**
   * The household's own OpenAI-compatible model server (Ollama, LM Studio, llama.cpp…), e.g.
   * `http://host.docker.internal:11434`. Signed-in learners reach it at /api/model/v1/….
   */
  MODEL_UPSTREAM?: string;
  /** Sent to the model server as `Authorization: Bearer …`. Never leaves this server. */
  MODEL_UPSTREAM_KEY?: string;
  /** An optional self-hosted OpenAI-compatible speech server, reached at /api/speech/v1/…. */
  SPEECH_UPSTREAM?: string;
  SPEECH_UPSTREAM_KEY?: string;
  /** Seconds to wait for an upstream to start answering (default 300, the most Node allows). */
  UPSTREAM_TIMEOUT_SECONDS?: string;
  /**
   * Request header that carries the real client IP and that clients cannot forge: set by your
   * own reverse proxy. Used only for sign-in rate limiting.
   */
  CLIENT_IP_HEADER?: string;
  /** Per-account storage limits for synced events. */
  SYNC_QUOTA_EVENTS?: string;
  SYNC_QUOTA_BYTES?: string;
  /** Size of the Postgres pool (default 3). */
  DB_POOL_MAX?: string;
  /** `1` adds Strict-Transport-Security. Only for a hostname that serves nothing over plain http. */
  HSTS?: string;
  /** Development and tests only; ignored when NODE_ENV is production. */
  DISABLE_RATE_LIMIT?: string;
}

/** A server this API forwards to. Fixed at start-up; nothing in a request can change it. */
export interface Upstream {
  /** scheme://host[:port] */
  origin: string;
  /** Path prefix in front of /v1 (usually empty). */
  basePath: string;
  key?: string;
}

export interface Config {
  databaseUrl: string;
  secret: string;
  /** Allowed origins, in the order given. */
  origins: string[];
  production: boolean;
  allowSignup: boolean;
  model?: Upstream;
  speech?: Upstream;
  upstreamTimeoutMs: number;
  clientIpHeader: string;
  quotaEvents: number;
  quotaBytes: number;
  poolMax: number;
  hsts: boolean;
  rateLimit: boolean;
  version: string;
}

/** Header the Node entrypoints fill in from the socket address when no proxy header is configured. */
export const SOCKET_IP_HEADER = 'x-socket-ip';

export const DEFAULT_QUOTA_EVENTS = 1_000_000;
export const DEFAULT_QUOTA_BYTES = 256 * 1024 * 1024;
/** Node's HTTP client gives up waiting for response headers after five minutes. */
export const MAX_UPSTREAM_TIMEOUT_SECONDS = 300;

export const VERSION: string = pkg.version;

export class ConfigError extends Error {}

function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0)
    throw new ConfigError(`${name} must be a positive integer`);
  return n;
}

export function parseOrigins(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new ConfigError(
        'APP_ORIGIN must be a comma-separated list of addresses such as https://box.example.ts.net',
      );
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new ConfigError('APP_ORIGIN must use http or https');
    }
    if (!out.includes(url.origin)) out.push(url.origin);
  }
  if (out.length === 0) throw new ConfigError('APP_ORIGIN is required');
  return out;
}

function parseUpstream(
  raw: string | undefined,
  key: string | undefined,
  name: string,
): Upstream | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ConfigError(`${name} must be a URL such as http://localhost:11434`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError(`${name} must use http or https`);
  }
  if (url.username || url.password) {
    throw new ConfigError(`${name} must not contain credentials; use ${name}_KEY`);
  }
  if (url.search || url.hash) throw new ConfigError(`${name} must not contain a query or fragment`);
  // People paste either form; the pass-through always adds /v1 itself.
  const basePath = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  return { origin: url.origin, basePath, key: key?.trim() || undefined };
}

export function readConfig(env: AppEnv): Config {
  if (!env.DATABASE_URL) throw new ConfigError('DATABASE_URL is required');
  if (!env.BETTER_AUTH_SECRET) throw new ConfigError('BETTER_AUTH_SECRET is required');
  const production = env.NODE_ENV === 'production';
  if (production && env.BETTER_AUTH_SECRET.length < 32) {
    throw new ConfigError('BETTER_AUTH_SECRET must be at least 32 characters in production');
  }
  const timeout = positiveInt(
    env.UPSTREAM_TIMEOUT_SECONDS,
    MAX_UPSTREAM_TIMEOUT_SECONDS,
    'UPSTREAM_TIMEOUT_SECONDS',
  );
  return {
    databaseUrl: env.DATABASE_URL,
    secret: env.BETTER_AUTH_SECRET,
    origins: parseOrigins(env.APP_ORIGIN),
    production,
    allowSignup: !isFalsy(env.ALLOW_SIGNUP),
    model: parseUpstream(env.MODEL_UPSTREAM, env.MODEL_UPSTREAM_KEY, 'MODEL_UPSTREAM'),
    speech: parseUpstream(env.SPEECH_UPSTREAM, env.SPEECH_UPSTREAM_KEY, 'SPEECH_UPSTREAM'),
    upstreamTimeoutMs: Math.min(timeout, MAX_UPSTREAM_TIMEOUT_SECONDS) * 1000,
    clientIpHeader: (env.CLIENT_IP_HEADER || SOCKET_IP_HEADER).toLowerCase(),
    quotaEvents: positiveInt(env.SYNC_QUOTA_EVENTS, DEFAULT_QUOTA_EVENTS, 'SYNC_QUOTA_EVENTS'),
    quotaBytes: positiveInt(env.SYNC_QUOTA_BYTES, DEFAULT_QUOTA_BYTES, 'SYNC_QUOTA_BYTES'),
    poolMax: positiveInt(env.DB_POOL_MAX, 3, 'DB_POOL_MAX'),
    hsts: isTruthy(env.HSTS),
    rateLimit: production || !isTruthy(env.DISABLE_RATE_LIMIT),
    version: VERSION,
  };
}

function isTruthy(value: string | undefined): boolean {
  const v = value?.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

function isFalsy(value: string | undefined): boolean {
  const v = value?.trim().toLowerCase();
  return v === '0' || v === 'false' || v === 'no' || v === 'off';
}

/** Pick the variables the app reads out of a process environment. */
export function envFromProcess(source: Record<string, string | undefined>): AppEnv {
  return {
    DATABASE_URL: source.DATABASE_URL ?? '',
    BETTER_AUTH_SECRET: source.BETTER_AUTH_SECRET ?? '',
    APP_ORIGIN: source.APP_ORIGIN ?? '',
    NODE_ENV: source.NODE_ENV,
    ALLOW_SIGNUP: source.ALLOW_SIGNUP,
    MODEL_UPSTREAM: source.MODEL_UPSTREAM,
    MODEL_UPSTREAM_KEY: source.MODEL_UPSTREAM_KEY,
    SPEECH_UPSTREAM: source.SPEECH_UPSTREAM,
    SPEECH_UPSTREAM_KEY: source.SPEECH_UPSTREAM_KEY,
    UPSTREAM_TIMEOUT_SECONDS: source.UPSTREAM_TIMEOUT_SECONDS,
    CLIENT_IP_HEADER: source.CLIENT_IP_HEADER,
    SYNC_QUOTA_EVENTS: source.SYNC_QUOTA_EVENTS,
    SYNC_QUOTA_BYTES: source.SYNC_QUOTA_BYTES,
    DB_POOL_MAX: source.DB_POOL_MAX,
    HSTS: source.HSTS,
    DISABLE_RATE_LIMIT: source.DISABLE_RATE_LIMIT,
  };
}
