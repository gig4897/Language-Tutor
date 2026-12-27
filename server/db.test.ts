// @vitest-environment node
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createIdleGuard, poolConfigFromUrl, withTransaction } from './db';
import { HAS_DB, TEST_DATABASE_URL } from './test/helpers';

/** Stop the event loop dead, the way a suspended function instance is: no timers, no I/O. */
function freeze(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

describe.skipIf(!HAS_DB)('database pool', () => {
  const pools: pg.Pool[] = [];
  const pool = (idleTimeoutMillis: number) => {
    const p = new pg.Pool({ ...poolConfigFromUrl(TEST_DATABASE_URL, 1), idleTimeoutMillis });
    pools.push(p);
    return p;
  };
  const backend = async (p: pg.Pool) =>
    (await p.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;

  afterEach(async () => {
    await Promise.all(pools.splice(0).map((p) => p.end()));
  });

  it('hands a request that follows a long freeze a fresh connection, not the stale idle one', async () => {
    const idle = 40;

    // Without the guard the first query after the freeze goes out on the old connection —
    // the one a real database would have closed in the meantime.
    const unguarded = pool(idle);
    const before = await backend(unguarded);
    freeze(idle * 4);
    expect(await backend(unguarded)).toBe(before);

    const guarded = pool(idle);
    const wake = createIdleGuard(idle);
    const first = await backend(guarded);
    wake.touch();
    freeze(idle * 4);
    await wake();
    expect(await backend(guarded)).not.toBe(first);
  });

  it('does not delay requests while the app is busy', async () => {
    let time = 0;
    const wake = createIdleGuard(10_000, () => time);
    let yielded = false;
    setTimeout(() => {
      yielded = true;
    }, 0);
    time = 9_999;
    await wake();
    expect(yielded).toBe(false);

    time += 10_000;
    await wake();
    expect(yielded).toBe(true);
  });

  it('rolls a transaction back when its body throws, and returns the client to the pool', async () => {
    const p = pool(10_000);
    await p.query('CREATE TEMP TABLE IF NOT EXISTS tx_probe (n int)');
    await expect(
      withTransaction(p, async (client) => {
        await client.query('INSERT INTO tx_probe VALUES (1)');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    // max is 1: this query can only run if the client was released.
    expect(Number((await p.query('SELECT count(*) AS n FROM tx_probe')).rows[0].n)).toBe(0);
    expect(
      await withTransaction(p, async (client) => (await client.query('SELECT 7 AS n')).rows[0].n),
    ).toBe(7);
  });
});
