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
  /**
   * Who may create an account. Unset: only the first account, while the server has none.
   * `true`: open until set back. `false`: closed, even for the first. Anything else stops the
   * server at start, so a typo can never leave sign-up open by accident.
   */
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
  /** Seconds a streamed answer may go quiet before it is cut off (default 120, at most 300). */
  UPSTREAM_IDLE_SECONDS?: string;
  /** Requests one account may have running on an upstream at once (default 4). */
  UPSTREAM_MAX_CONCURRENT?: string;
  /** Largest request body forwarded to an upstream, in MiB (default and maximum 32). */
  UPSTREAM_MAX_BODY_MB?: string;
  /**
   * Request header in which your own reverse proxy passes the visitor's address. Honoured only
   * when the connection itself comes from a loopback or private address (i.e. from that
   * proxy); from anywhere else the header is replaced by the connection's own address.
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

/** `first`: an account may be created only while the server has none. */
export type SignupPolicy = 'open' | 'closed' | 'first';

export interface Config {
  databaseUrl: string;
  secret: string;
  /** Allowed origins, in the order given. */
  origins: string[];
  production: boolean;
  signup: SignupPolicy;
  model?: Upstream;
  speech?: Upstream;
  upstreamTimeoutMs: number;
  upstreamIdleMs: number;
  upstreamMaxConcurrent: number;
  upstreamMaxBodyBytes: number;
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
export const DEFAULT_UPSTREAM_IDLE_SECONDS = 120;
export const DEFAULT_UPSTREAM_MAX_CONCURRENT = 4;
/** Chat requests can carry a photo (the Lens); speech requests carry audio. */
export const MAX_UPSTREAM_BODY_MB = 32;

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
    signup: parseSignupPolicy(env.ALLOW_SIGNUP),
    model: parseUpstream(env.MODEL_UPSTREAM, env.MODEL_UPSTREAM_KEY, 'MODEL_UPSTREAM'),
    speech: parseUpstream(env.SPEECH_UPSTREAM, env.SPEECH_UPSTREAM_KEY, 'SPEECH_UPSTREAM'),
    upstreamTimeoutMs: Math.min(timeout, MAX_UPSTREAM_TIMEOUT_SECONDS) * 1000,
    upstreamIdleMs:
      Math.min(
        positiveInt(
          env.UPSTREAM_IDLE_SECONDS,
          DEFAULT_UPSTREAM_IDLE_SECONDS,
          'UPSTREAM_IDLE_SECONDS',
        ),
        MAX_UPSTREAM_TIMEOUT_SECONDS,
      ) * 1000,
    upstreamMaxConcurrent: positiveInt(
      env.UPSTREAM_MAX_CONCURRENT,
      DEFAULT_UPSTREAM_MAX_CONCURRENT,
      'UPSTREAM_MAX_CONCURRENT',
    ),
    upstreamMaxBodyBytes:
      Math.min(
        positiveInt(env.UPSTREAM_MAX_BODY_MB, MAX_UPSTREAM_BODY_MB, 'UPSTREAM_MAX_BODY_MB'),
        MAX_UPSTREAM_BODY_MB,
      ) *
      1024 *
      1024,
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

function parseSignupPolicy(value: string | undefined): SignupPolicy {
  const v = value?.trim().toLowerCase() ?? '';
  if (v === '') return 'first';
  if (['true', '1', 'yes', 'on'].includes(v)) return 'open';
  if (['false', '0', 'no', 'off'].includes(v)) return 'closed';
  // Guessing here would mean guessing "open" or "closed" for somebody's server. Stop instead.
  throw new ConfigError(
    `ALLOW_SIGNUP must be "true" or "false" (or left unset to allow only the first account), not ${JSON.stringify(value)}`,
  );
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
    UPSTREAM_IDLE_SECONDS: source.UPSTREAM_IDLE_SECONDS,
    UPSTREAM_MAX_CONCURRENT: source.UPSTREAM_MAX_CONCURRENT,
    UPSTREAM_MAX_BODY_MB: source.UPSTREAM_MAX_BODY_MB,
    CLIENT_IP_HEADER: source.CLIENT_IP_HEADER,
    SYNC_QUOTA_EVENTS: source.SYNC_QUOTA_EVENTS,
    SYNC_QUOTA_BYTES: source.SYNC_QUOTA_BYTES,
    DB_POOL_MAX: source.DB_POOL_MAX,
    HSTS: source.HSTS,
    DISABLE_RATE_LIMIT: source.DISABLE_RATE_LIMIT,
  };
}
