// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SIGNUP_CLOSED } from './app';
import {
  Client,
  HAS_DB,
  PASSWORD,
  createHarnessOn,
  createScratchDatabase,
  randomEmail,
} from './test/helpers';
import type { Harness, ScratchDatabase } from './test/helpers';

const signUp = (c: Client, email = randomEmail()) =>
  c.post('/api/auth/sign-up/email', { name: '', email, password: PASSWORD });
const health = async (h: Harness) =>
  (await (await new Client(h.app).get('/api/health')).json()) as { signup: boolean };
const codeOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string; message: string } }).error;

/**
 * These need a server with no accounts, so each group gets its own empty database beside the
 * shared test one.
 */
describe.skipIf(!HAS_DB)('who may create an account', () => {
  describe('by default: the first account only', () => {
    let db: ScratchDatabase;
    let h: Harness;
    beforeAll(async () => {
      db = await createScratchDatabase();
      h = createHarnessOn(db.url, { ALLOW_SIGNUP: undefined });
    });
    afterAll(async () => {
      await h?.close();
      await db?.drop();
    });

    it('lets the first person in, then closes the door behind them', async () => {
      expect(await health(h)).toMatchObject({ signup: true });

      const owner = new Client(h.app);
      const email = randomEmail();
      const first = await signUp(owner, email);
      expect(first.status).toBe(200);
      expect((await owner.sync([])).status).toBe(200);

      // Health reports what is true now, not what the setting says.
      expect(await health(h)).toMatchObject({ signup: false });

      const stranger = new Client(h.app);
      const second = await signUp(stranger);
      expect(second.status).toBe(403);
      const error = await codeOf(second);
      expect(error.code).toBe('signup_closed');
      expect(error.message).toBe(SIGNUP_CLOSED);
      expect(stranger.cookies.size).toBe(0);
      // No account means no model, no storage.
      expect((await stranger.sync([])).status).toBe(401);
      expect((await stranger.get('/api/model/v1/models')).status).not.toBe(200);
      const users = await h.pool.query('SELECT count(*)::int AS n FROM "user"');
      expect(users.rows[0].n).toBe(1);

      // The refusal does not depend on the email: a taken one gets the same answer.
      const taken = await signUp(new Client(h.app), email);
      expect(taken.status).toBe(403);
      expect((await codeOf(taken)).code).toBe('signup_closed');

      // The owner still signs in.
      expect(
        (await new Client(h.app).post('/api/auth/sign-in/email', { email, password: PASSWORD }))
          .status,
      ).toBe(200);
    });

    it('ALLOW_SIGNUP=true reopens it for as long as it is set; setting it back closes it again', async () => {
      const open = createHarnessOn(db.url, { ALLOW_SIGNUP: 'true' });
      try {
        expect(await health(open)).toMatchObject({ signup: true });
        expect((await signUp(new Client(open.app))).status).toBe(200);
      } finally {
        await open.close();
      }
      expect((await signUp(new Client(h.app))).status).toBe(403);
      expect((await h.pool.query('SELECT count(*)::int AS n FROM "user"')).rows[0].n).toBe(2);
    });

    it('opens for one account again if the server is emptied', async () => {
      await h.pool.query('DELETE FROM "user"');
      await new Promise((resolve) => setTimeout(resolve, 3_100)); // health may repeat itself for a few seconds
      expect(await health(h)).toMatchObject({ signup: true });
      expect((await signUp(new Client(h.app))).status).toBe(200);
      expect((await signUp(new Client(h.app))).status).toBe(403);
    });
  });

  describe('a race for the first account', () => {
    let db: ScratchDatabase;
    let h: Harness;
    beforeAll(async () => {
      db = await createScratchDatabase();
      h = createHarnessOn(db.url, { ALLOW_SIGNUP: undefined });
    });
    afterAll(async () => {
      await h?.close();
      await db?.drop();
    });

    it('has exactly one winner', async () => {
      const results = await Promise.all(Array.from({ length: 6 }, () => signUp(new Client(h.app))));
      const statuses = results.map((res) => res.status).sort();
      expect(statuses).toEqual([200, 403, 403, 403, 403, 403]);
      expect((await h.pool.query('SELECT count(*)::int AS n FROM "user"')).rows[0].n).toBe(1);
    });
  });

  describe('ALLOW_SIGNUP=false', () => {
    let db: ScratchDatabase;
    let h: Harness;
    beforeAll(async () => {
      db = await createScratchDatabase();
      h = createHarnessOn(db.url, { ALLOW_SIGNUP: 'false' });
    });
    afterAll(async () => {
      await h?.close();
      await db?.drop();
    });

    it('is closed even for the first account', async () => {
      expect(await health(h)).toMatchObject({ signup: false });
      const res = await signUp(new Client(h.app));
      expect(res.status).toBe(403);
      expect((await codeOf(res)).code).toBe('signup_closed');
      expect((await h.pool.query('SELECT count(*)::int AS n FROM "user"')).rows[0].n).toBe(0);
    });
  });
});
