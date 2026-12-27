/**
 * Sign-in against the same-origin API (/api/auth/*, Better Auth on the server).
 *
 * The session lives in an HttpOnly cookie that page script never sees. What this client keeps is
 * only who is signed in (id, email, name) — cached on the device so the app still knows its
 * learner when it is opened offline.
 */
import type { Account, AuthClient } from '@/contracts/services';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_taken'
  | 'invalid_email'
  | 'weak_password'
  | 'wrong_password'
  | 'reauth_required'
  | 'rate_limited'
  | 'offline'
  | 'server';

/** Messages are written to be shown to the learner as they are. */
const MESSAGES: Record<AuthErrorCode, string> = {
  invalid_credentials: "That email and password don't match. Check them and try again.",
  email_taken: 'There is already an account with that email. Try signing in instead.',
  invalid_email: "That doesn't look like an email address.",
  weak_password: `Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`,
  wrong_password: "That password isn't right.",
  reauth_required: 'Enter your password to confirm.',
  rate_limited: 'Too many attempts. Wait a moment and try again.',
  offline: "You're offline. Try again when you're connected.",
  server: 'Something went wrong on our side. Try again in a moment.',
};

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  /** HTTP status, when the server answered. */
  readonly status?: number;
  /** Seconds to wait before retrying, for `rate_limited`. */
  readonly retryAfter?: number;

  constructor(
    code: AuthErrorCode,
    extra: { status?: number; retryAfter?: number; message?: string } = {},
  ) {
    super(extra.message ?? MESSAGES[code]);
    this.name = 'AuthError';
    this.code = code;
    this.status = extra.status;
    this.retryAfter = extra.retryAfter;
  }
}

export interface AuthClientOptions {
  fetch?: typeof fetch;
  /** Prefix for API paths. Same origin ('') in the app. */
  baseUrl?: string;
  /** Where the signed-in account is remembered. Defaults to localStorage; null disables it. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** Called after the server has deleted an account, to remove its data from this device. */
  onAccountDeleted?: (accountId: string) => void | Promise<void>;
}

/** The contract plus one optional argument: the password, for a sign-in older than a day. */
export interface LocalAuthClient extends AuthClient {
  deleteAccount(password?: string): Promise<void>;
  /**
   * `first` puts the listener ahead of the others. The sync engine uses it so the event store
   * has started switching accounts before any other listener reacts to the change.
   */
  subscribe(listener: (account: Account | null) => void, options?: { first?: boolean }): () => void;
  /** Stop listening for sign-ins made in other tabs. */
  close(): void;
}

export const ACCOUNT_STORAGE_KEY = 'language-tutor.account';
const CHANNEL = 'language-tutor:auth';

/** Server error codes (see server/app.ts) → what the learner needs to know. */
const SERVER_CODES: Record<string, AuthErrorCode> = {
  invalid_email_or_password: 'invalid_credentials',
  invalid_email: 'invalid_email',
  user_already_exists: 'email_taken',
  user_already_exists_use_another_email: 'email_taken',
  password_too_short: 'weak_password',
  password_too_long: 'weak_password',
  invalid_password: 'wrong_password',
  reauth_required: 'reauth_required',
  session_expired: 'reauth_required',
  session_not_fresh: 'reauth_required',
  rate_limited: 'rate_limited',
};

function toAccount(user: unknown): Account | null {
  if (typeof user !== 'object' || user === null) return null;
  const { id, email, name } = user as Record<string, unknown>;
  if (typeof id !== 'string' || !id || typeof email !== 'string') return null;
  return typeof name === 'string' && name.trim() ? { id, email, name: name.trim() } : { id, email };
}

function sameAccount(a: Account | null, b: Account | null): boolean {
  return a?.id === b?.id && a?.email === b?.email && a?.name === b?.name;
}

function defaultStorage(): AuthClientOptions['storage'] {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage blocked by the browser
  }
}

class FetchAuthClient implements LocalAuthClient {
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;
  private readonly storage: AuthClientOptions['storage'];
  private readonly onAccountDeleted?: AuthClientOptions['onAccountDeleted'];
  private listeners: Array<(account: Account | null) => void> = [];
  private readonly channel: BroadcastChannel | null;
  private account: Account | null;
  private checking: Promise<Account | null> | null = null;
  /** Bumped by every sign-in/out so a slower session check cannot overwrite a newer answer. */
  private epoch = 0;

  constructor(options: AuthClientOptions) {
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.baseUrl = options.baseUrl ?? '';
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.onAccountDeleted = options.onAccountDeleted;
    this.account = this.readCache();
    // Tabs of the app share the cookie and the remembered account; a channel tells them when it
    // changes. Without shared storage there is nothing for another tab to read, so no channel.
    this.channel =
      !this.storage || typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel(CHANNEL);
    if (this.channel) {
      (this.channel as { unref?: () => void }).unref?.();
      // Another tab signed in or out: the cookie is shared, so follow it.
      this.channel.onmessage = () => this.set(this.readCache(), false);
    }
  }

  current(): Promise<Account | null> {
    this.checking ??= this.check().finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  async signUp(email: string, password: string, name?: string): Promise<Account> {
    this.checkPassword(password);
    const body = await this.send('POST', '/api/auth/sign-up/email', {
      email: email.trim(),
      password,
      name: name?.trim() ?? '',
    });
    return this.signedIn(body);
  }

  async signIn(email: string, password: string): Promise<Account> {
    const body = await this.send('POST', '/api/auth/sign-in/email', {
      email: email.trim(),
      password,
    });
    return this.signedIn(body);
  }

  async signOut(): Promise<void> {
    try {
      await this.send('POST', '/api/auth/sign-out', {});
    } catch (err) {
      // Already signed out on the server is fine. Offline is not: the cookie would survive and
      // the app would silently be signed in again later, so let the caller know.
      if (!(err instanceof AuthError) || err.status !== 401) throw err;
    }
    this.epoch += 1;
    this.set(null);
  }

  async deleteAccount(password?: string): Promise<void> {
    const id = this.account?.id;
    try {
      await this.send('DELETE', '/api/account', password ? { password } : undefined);
    } catch (err) {
      if (err instanceof AuthError && err.status === 401)
        throw new AuthError('reauth_required', {
          status: 401,
          message: 'Sign in again to delete your account.',
        });
      throw err;
    }
    this.epoch += 1;
    this.set(null);
    if (id) await this.onAccountDeleted?.(id);
  }

  subscribe(
    listener: (account: Account | null) => void,
    options: { first?: boolean } = {},
  ): () => void {
    this.listeners = options.first ? [listener, ...this.listeners] : [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  close(): void {
    this.listeners = [];
    this.channel?.close();
  }

  /* ───────────── internals ───────────── */

  private checkPassword(password: string): void {
    if (password.length < PASSWORD_MIN_LENGTH) throw new AuthError('weak_password');
    if (password.length > PASSWORD_MAX_LENGTH) {
      throw new AuthError('weak_password', {
        message: `Passwords can be up to ${PASSWORD_MAX_LENGTH} characters.`,
      });
    }
  }

  private signedIn(body: unknown): Account {
    const account = toAccount((body as { user?: unknown } | null)?.user);
    if (!account) throw new AuthError('server');
    this.epoch += 1;
    this.set(account);
    return account;
  }

  /** Ask the server who the cookie belongs to. Offline, or if the server is unwell, trust the cache. */
  private async check(): Promise<Account | null> {
    const epoch = this.epoch;
    let body: unknown;
    try {
      body = await this.send('GET', '/api/auth/get-session');
    } catch {
      return this.account;
    }
    if (epoch !== this.epoch) return this.account;
    this.set(toAccount((body as { user?: unknown } | null)?.user));
    return this.account;
  }

  private async send(method: string, path: string, body?: unknown): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        credentials: 'same-origin',
        headers:
          body === undefined
            ? { accept: 'application/json' }
            : { accept: 'application/json', 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new AuthError('offline');
    }
    const data: unknown = await res.json().catch(() => null);
    if (res.ok) return data;

    const error = (data as { error?: { code?: unknown } } | null)?.error;
    const serverCode = typeof error?.code === 'string' ? error.code : '';
    const retry = Number(res.headers.get('retry-after'));
    const code: AuthErrorCode =
      res.status === 429 ? 'rate_limited' : (SERVER_CODES[serverCode] ?? 'server');
    throw new AuthError(code, {
      status: res.status,
      retryAfter: Number.isFinite(retry) && retry > 0 ? retry : undefined,
    });
  }

  private set(account: Account | null, announce = true): void {
    if (sameAccount(this.account, account)) return;
    this.account = account;
    if (announce) {
      this.writeCache(account);
      try {
        this.channel?.postMessage('changed');
      } catch {
        // Other tabs find out on their next session check.
      }
    }
    for (const listener of this.listeners) {
      try {
        listener(account);
      } catch (err) {
        console.error('[auth] listener failed', err);
      }
    }
  }

  private readCache(): Account | null {
    try {
      const raw = this.storage?.getItem(ACCOUNT_STORAGE_KEY);
      return raw ? toAccount(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }

  private writeCache(account: Account | null): void {
    try {
      if (account) this.storage?.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(account));
      else this.storage?.removeItem(ACCOUNT_STORAGE_KEY);
    } catch {
      // Storage full or blocked: the next session check restores the account.
    }
  }
}

export function createAuthClient(options: AuthClientOptions = {}): LocalAuthClient {
  return new FetchAuthClient(options);
}
