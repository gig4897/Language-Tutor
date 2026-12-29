import { describe, expect, it } from 'vitest';
import {
  base64Url,
  challengeFor,
  createVerifier,
  exchangeOpenRouterCode,
  openRouterAuthUrl,
} from './pkce';
import { createTransport } from './reach';
import { fakeFetch, jsonResponse } from './test-helpers';

describe('PKCE', () => {
  it('derives the S256 challenge of RFC 7636 appendix B', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('creates a 43-character URL-safe verifier, different every time', () => {
    const a = createVerifier();
    const b = createVerifier();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('base64url has no padding and no + or /', () => {
    expect(base64Url(Uint8Array.from([251, 255, 254]))).toBe('-__-');
    expect(base64Url(Uint8Array.from([1]))).toBe('AQ');
  });

  it('builds the OpenRouter authorization URL', () => {
    const url = new URL(
      openRouterAuthUrl({
        callbackUrl: 'https://app.example.com/connect/callback',
        challenge: 'CH',
        state: 'ST',
        keyLabel: 'Continuo',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      callback_url: 'https://app.example.com/connect/callback',
      code_challenge: 'CH',
      code_challenge_method: 'S256',
      state: 'ST',
      key_label: 'Continuo',
    });
  });

  it('exchanges the code and verifier for a key', async () => {
    const fake = fakeFetch(() => jsonResponse({ key: 'sk-or-v1-abc' }));
    const key = await exchangeOpenRouterCode(
      createTransport({ fetch: fake.fetch }),
      'CODE',
      'VERIFIER',
    );
    expect(key).toBe('sk-or-v1-abc');
    expect(fake.calls[0]!.url).toBe('https://openrouter.ai/api/v1/auth/keys');
    expect(fake.calls[0]!.method).toBe('POST');
    expect(fake.calls[0]!.body).toEqual({
      code: 'CODE',
      code_verifier: 'VERIFIER',
      code_challenge_method: 'S256',
    });
    expect(fake.calls[0]!.headers.authorization).toBeUndefined();
  });

  it('fails clearly when OpenRouter rejects the exchange or returns no key', async () => {
    const rejected = fakeFetch(() =>
      jsonResponse({ error: { message: 'Invalid code', code: 403 } }, 403),
    );
    await expect(
      exchangeOpenRouterCode(createTransport({ fetch: rejected.fetch }), 'CODE', 'V'),
    ).rejects.toMatchObject({ code: 'auth', status: 403 });
    const empty = fakeFetch(() => jsonResponse({}));
    await expect(
      exchangeOpenRouterCode(createTransport({ fetch: empty.fetch }), 'CODE', 'V'),
    ).rejects.toMatchObject({ code: 'auth' });
  });
});
