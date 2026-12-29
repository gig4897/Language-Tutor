import { afterEach, describe, expect, it } from 'vitest';
import type { Account } from '@/contracts/services';
import { ACCOUNT_STORAGE_KEY, AuthError, createAuthClient } from './auth-client';
import type { LocalAuthClient } from './auth-client';
import { FakeApi, settle } from './test-utils';

const PASSWORD = 'a long password';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const clients: LocalAuthClient[] = [];
function setup(storage = memoryStorage()) {
  const api = new FakeApi();
  const deleted: string[] = [];
  const auth = createAuthClient({
    fetch: api.fetch,
    storage,
    onAccountDeleted: (id) => void deleted.push(id),
  });
  clients.push(auth);
  const changes: Array<Account | null> = [];
  auth.subscribe((account) => changes.push(account));
  return { api, auth, storage, changes, deleted };
}

afterEach(() => {
  for (const client of clients.splice(0)) client.close();
});

async function failure(promise: Promise<unknown>): Promise<AuthError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AuthError);
    return err as AuthError;
  }
  throw new Error('expected the call to fail');
}

describe('auth client', () => {
  it('signs up, remembers the account and tells subscribers', async () => {
    const { api, auth, storage, changes } = setup();
    const account = await auth.signUp(' ada@example.test ', PASSWORD, 'Ada');

    expect(account).toEqual({ id: 'user_1', email: 'ada@example.test', name: 'Ada' });
    expect(changes).toEqual([account]);
    expect(await auth.current()).toEqual(account);
    expect(JSON.parse(storage.data.get(ACCOUNT_STORAGE_KEY)!)).toEqual(account);
    expect(api.calls[0]).toBe('POST /api/auth/sign-up/email');
  });

  it('leaves the name out when there is none', async () => {
    const { auth } = setup();
    expect(await auth.signUp('ada@example.test', PASSWORD)).toEqual({
      id: 'user_1',
      email: 'ada@example.test',
    });
  });

  it('checks password length before asking the server', async () => {
    const { api, auth } = setup();
    const short = await failure(auth.signUp('ada@example.test', 'too short'));
    expect(short.code).toBe('weak_password');
    expect(short.message).toContain('10');
    expect((await failure(auth.signUp('ada@example.test', 'x'.repeat(200)))).code).toBe(
      'weak_password',
    );
    expect(api.calls).toEqual([]);
  });

  it('signs in and out', async () => {
    const { api, auth, storage, changes } = setup();
    const user = api.addUser('ada@example.test', PASSWORD);

    const account = await auth.signIn('ada@example.test', PASSWORD);
    expect(account).toEqual({ id: user.id, email: user.email });

    await auth.signOut();
    expect(api.session).toBeNull();
    expect(await auth.current()).toBeNull();
    expect(storage.data.has(ACCOUNT_STORAGE_KEY)).toBe(false);
    expect(changes).toEqual([account, null]);
  });

  it('turns server errors into messages a learner can read', async () => {
    const { api, auth, changes } = setup();
    api.addUser('ada@example.test', PASSWORD);

    const wrong = await failure(auth.signIn('ada@example.test', 'not the password'));
    expect(wrong.code).toBe('invalid_credentials');
    expect(wrong.status).toBe(401);
    expect(wrong.message).toMatch(/don't match/);

    expect((await failure(auth.signUp('ada@example.test', PASSWORD))).code).toBe('email_taken');

    api.failWith = 429;
    api.retryAfter = '7';
    const limited = await failure(auth.signIn('ada@example.test', PASSWORD));
    expect(limited.code).toBe('rate_limited');
    expect(limited.retryAfter).toBe(7);

    api.failWith = 500;
    expect((await failure(auth.signIn('ada@example.test', PASSWORD))).code).toBe('server');

    api.failWith = 'network';
    expect((await failure(auth.signIn('ada@example.test', PASSWORD))).code).toBe('offline');
    expect(changes).toEqual([]);
  });

  it('trusts the remembered account while offline, and corrects it once the server answers', async () => {
    const account = { id: 'user_9', email: 'ada@example.test' };
    const { api, auth, storage, changes } = setup(
      memoryStorage({ [ACCOUNT_STORAGE_KEY]: JSON.stringify(account) }),
    );

    api.failWith = 'network';
    expect(await auth.current()).toEqual(account);
    api.failWith = 503;
    expect(await auth.current()).toEqual(account);
    expect(changes).toEqual([]);

    // Back online: the session turns out to have expired.
    api.failWith = null;
    expect(await auth.current()).toBeNull();
    expect(changes).toEqual([null]);
    expect(storage.data.has(ACCOUNT_STORAGE_KEY)).toBe(false);
  });

  it('picks up a session it did not know about (cookie set in an earlier visit)', async () => {
    const { api, auth, changes } = setup();
    const user = api.addUser('ada@example.test', PASSWORD);
    api.session = user.id;
    expect(await auth.current()).toEqual({ id: user.id, email: user.email });
    expect(changes).toHaveLength(1);
  });

  it('shares one session check between simultaneous callers', async () => {
    const { api, auth } = setup();
    await Promise.all([auth.current(), auth.current(), auth.current()]);
    expect(api.calls).toEqual(['GET /api/auth/get-session']);
  });

  it('does not let a slow session check undo a sign-in that finished meanwhile', async () => {
    const { api, auth } = setup();
    api.addUser('ada@example.test', PASSWORD);
    const check = auth.current(); // asks while signed out…
    const account = await auth.signIn('ada@example.test', PASSWORD); // …and the sign-in lands first
    await check;
    expect(await auth.current()).toEqual(account);
  });

  it('refuses to pretend a sign-out worked while offline', async () => {
    const { api, auth } = setup();
    await auth.signUp('ada@example.test', PASSWORD);
    api.failWith = 'network';
    expect((await failure(auth.signOut())).code).toBe('offline');
    api.failWith = null;
    expect(await auth.current()).not.toBeNull();
  });

  it('deletes the account, signs out and has the device copy removed', async () => {
    const { api, auth, changes, deleted } = setup();
    const account = await auth.signUp('ada@example.test', PASSWORD);

    expect((await failure(auth.deleteAccount('wrong password'))).code).toBe('wrong_password');
    expect(deleted).toEqual([]);

    await auth.deleteAccount(PASSWORD);
    expect(api.users.size).toBe(0);
    expect(deleted).toEqual([account.id]);
    expect(changes).toEqual([account, null]);
    expect(api.calls.at(-1)).toBe('DELETE /api/account');
  });

  it('asks for the password when the server wants it before deleting', async () => {
    const { api, auth, changes } = setup();
    const account = await auth.signUp('ada@example.test', PASSWORD);
    // The server always requires the password; without one nothing is deleted.
    expect((await failure(auth.deleteAccount())).code).toBe('reauth_required');
    expect(api.users.size).toBe(1);
    expect(changes).toEqual([account]);

    api.session = null;
    expect((await failure(auth.deleteAccount(PASSWORD))).code).toBe('reauth_required');
  });

  it('explains a closed server and an address the server does not know', async () => {
    const answering = (status: number, code: string) =>
      createAuthClient({
        storage: null,
        fetch: async () =>
          new Response(JSON.stringify({ error: { code, message: code } }), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
      });

    for (const [status, code] of [
      [403, 'signup_closed'],
      [400, 'email_password_sign_up_disabled'],
    ] as const) {
      const closed = await failure(answering(status, code).signUp('new@example.test', PASSWORD));
      expect(closed.code).toBe('signup_closed');
      // Says who can fix it and exactly how.
      expect(closed.message).toMatch(
        /set ALLOW_SIGNUP=true, create the accounts, then set it back to false/,
      );
    }

    const elsewhere = await failure(
      answering(403, 'bad_origin').signIn('ada@example.test', PASSWORD),
    );
    expect(elsewhere.code).toBe('origin_not_allowed');
    expect(elsewhere.message).toMatch(/APP_ORIGIN/);
  });

  it('never speaks of the server as "ours": it is the learner’s own', async () => {
    const { api, auth } = setup();
    api.failWith = 500;
    const error = await failure(auth.signIn('ada@example.test', PASSWORD));
    expect(error.message).toMatch(/This server/);
    expect(error.message).not.toMatch(/\bour\b|\bwe\b/i);
  });

  it('follows a sign-in made in another tab', async () => {
    const storage = memoryStorage();
    const api = new FakeApi();
    const tabA = createAuthClient({ fetch: api.fetch, storage });
    const tabB = createAuthClient({ fetch: api.fetch, storage });
    clients.push(tabA, tabB);
    const seen: Array<Account | null> = [];
    tabB.subscribe((account) => seen.push(account));

    const account = await tabA.signUp('ada@example.test', PASSWORD);
    await settle();
    expect(seen).toEqual([account]);
  });
});

describe('app-only mode (no server)', () => {
  it('reports signed out and never makes a request', async () => {
    let calls = 0;
    const fetchSpy: typeof fetch = async () => {
      calls += 1;
      return new Response('{}');
    };
    const storage = memoryStorage({
      [ACCOUNT_STORAGE_KEY]: JSON.stringify({ id: 'u1', email: 'ada@example.test' }),
    });
    const auth = createAuthClient({ enabled: false, fetch: fetchSpy, storage });
    const changes: unknown[] = [];
    auth.subscribe((account) => changes.push(account));

    expect(await auth.current()).toBeNull();
    await auth.signOut();
    for (const attempt of [
      auth.signIn('ada@example.test', PASSWORD),
      auth.signUp('ada@example.test', PASSWORD),
      auth.deleteAccount(),
    ]) {
      const error = await failure(attempt);
      expect(error.code).toBe('no_server');
      expect(error.message).toMatch(/stays on this device/);
    }
    auth.close();

    expect(calls).toBe(0);
    expect(changes).toEqual([]);
  });
});
