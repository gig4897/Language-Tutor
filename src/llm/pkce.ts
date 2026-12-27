/**
 * OpenRouter sign-in with OAuth PKCE (openrouter.ai/docs/guides/overview/auth/oauth, read
 * 2026-12-27):
 *   1. send the learner to https://openrouter.ai/auth?callback_url=…&code_challenge=…
 *      &code_challenge_method=S256 (optional: state, key_label);
 *   2. OpenRouter redirects back to callback_url with ?code=… (and state, unchanged);
 *   3. POST https://openrouter.ai/api/v1/auth/keys {code, code_verifier, code_challenge_method}
 *      returns {key}: an API key on the learner's own account.
 * The code is single-use and expires after 10 minutes; without the verifier it is useless.
 */
import { ModelError } from '@/contracts/model';
import { HINTS, httpError } from './errors';
import type { Transport } from './reach';

export const OPENROUTER_AUTH_URL = 'https://openrouter.ai/auth';
export const OPENROUTER_EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';
/** Route in the app that receives the redirect. */
export const OAUTH_CALLBACK_PATH = '/connect/callback';
/** OpenRouter's codes last 10 minutes. */
export const OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;

export function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i] as number);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 32 random bytes → a 43-character verifier (RFC 7636 allows 43–128). */
export function createVerifier(cryptoImpl: Crypto = globalThis.crypto): string {
  return base64Url(cryptoImpl.getRandomValues(new Uint8Array(32)));
}

/** S256: base64url(SHA-256(verifier)). */
export async function challengeFor(
  verifier: string,
  cryptoImpl: Crypto = globalThis.crypto,
): Promise<string> {
  const digest = await cryptoImpl.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export interface AuthUrlOptions {
  callbackUrl: string;
  challenge: string;
  state?: string;
  /** Prefills the label of the key OpenRouter creates. */
  keyLabel?: string;
}

export function openRouterAuthUrl(options: AuthUrlOptions): string {
  const url = new URL(OPENROUTER_AUTH_URL);
  url.searchParams.set('callback_url', options.callbackUrl);
  url.searchParams.set('code_challenge', options.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (options.state) url.searchParams.set('state', options.state);
  if (options.keyLabel) url.searchParams.set('key_label', options.keyLabel);
  return url.toString();
}

/** Trade the authorization code for the learner's key. The key is returned to src/llm only. */
export async function exchangeOpenRouterCode(
  transport: Transport,
  code: string,
  verifier: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await transport.send(
    OPENROUTER_EXCHANGE_URL,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
      signal,
    },
    { preset: 'openrouter', reach: 'public' },
  );
  if (!response.ok) {
    const err = httpError(response.status, await response.text().catch(() => ''), {
      preset: 'openrouter',
      reach: 'public',
    });
    throw new ModelError(
      'auth',
      `OpenRouter did not accept the sign-in (HTTP ${response.status}).`,
      'Start the sign-in again.',
      err.status,
    );
  }
  const json = (await response.json().catch(() => null)) as { key?: unknown } | null;
  if (!json || typeof json.key !== 'string' || !json.key) {
    throw new ModelError('auth', 'OpenRouter did not return a key.', HINTS.auth);
  }
  return json.key;
}
