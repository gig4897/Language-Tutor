// @vitest-environment node
/**
 * End to end, in one process: real client code (event store on IndexedDB, auth client, sync
 * engine) on several simulated devices, talking to the real API (`app.fetch`) backed by the
 * test database. Each device has its own database and its own cookie jar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LearnEvent } from '../src/contracts/learner';
import { createAuthClient } from '../src/data/auth-client';
import type { LocalAuthClient } from '../src/data/auth-client';
import { createEventStore } from '../src/data/event-store';
import type { LocalEventStore } from '../src/data/event-store';
import { createSyncEngine } from '../src/data/sync-engine';
import type { LocalSyncEngine } from '../src/data/sync-engine';
import { encounter, freshDbName, ids, manualTimers, profileSet } from '../src/data/test-utils';
import { Client, HAS_DB, PASSWORD, createHarness, randomEmail } from './test/helpers';
import type { Harness } from './test/helpers';

interface Device {
  http: Client;
  events: LocalEventStore;
  auth: LocalAuthClient;
  sync: LocalSyncEngine;
}

describe.skipIf(!HAS_DB)('two devices, one account', () => {
  let h: Harness;
  const devices: Device[] = [];

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    for (const d of devices) {
      d.sync.dispose();
      d.auth.close();
      d.events.close();
    }
    await h?.close();
  });

  function device(label: string): Device {
    const http = new Client(h.app);
    const timers = manualTimers(Date.now()); // no background retries or debounces: the test drives every sync
    const events = createEventStore({ name: freshDbName(label) });
    const auth = createAuthClient({ fetch: http.fetch, storage: null });
    const sync = createSyncEngine({
      events,
      auth,
      fetch: http.fetch,
      listen: false,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
    });
    const d = { http, events, auth, sync };
    devices.push(d);
    return d;
  }

  const view = async (d: Device) => ({
    es: await d.events.all('es'),
    fr: await d.events.all('fr'),
    account: await d.events.all(null),
  });

  async function serverRows(userId: string): Promise<string[]> {
    const rows = await h.pool.query<{ id: string }>(
      'SELECT id FROM events WHERE user_id = $1 ORDER BY seq',
      [userId],
    );
    return rows.rows.map((r) => r.id);
  }

  it('converges to the same event log on every device', async () => {
    const email = randomEmail();
    const phone = device('phone');
    const laptop = device('laptop');

    // The phone is used as a guest first.
    const guestEvents = await phone.events.append([
      profileSet('activeLang', 'es'),
      encounter('es:lex:hola'),
      encounter('es:lex:gracias'),
      {
        type: 'item.introduced',
        lang: 'es',
        itemId: 'es:lex:mercado',
        source: 'lens-text',
        snapshot: { text: 'mercado', en: 'market' },
      },
    ]);
    expect((await phone.sync.syncNow()).state).toBe('signed-out');

    // Signing up adopts the guest work and pushes it.
    const account = await phone.auth.signUp(email, PASSWORD, 'Ada');
    expect(await phone.sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect(await serverRows(account.id)).toEqual(ids(guestEvents));

    // The laptop signs in to the same account and receives everything.
    expect(await laptop.auth.signIn(email, PASSWORD)).toEqual(account);
    expect(await laptop.sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect(await view(laptop)).toEqual(await view(phone));
    expect((await laptop.events.all('es')).map((e) => e.id)).toEqual(ids(guestEvents));
    expect(await laptop.events.deviceId()).not.toBe(await phone.events.deviceId());

    // Both devices are used before either syncs again.
    const onPhone = await phone.events.append([
      encounter('es:lex:agua'),
      encounter('fr:lex:eau', { lang: 'fr' }),
    ]);
    const onLaptop = await laptop.events.append([
      encounter('es:lex:pan'),
      profileSet('weeklyGoalDays', 5),
      {
        type: 'error.logged',
        lang: 'es',
        said: 'yo sabo',
        corrected: 'yo sé',
        note: 'Irregular first person of saber. “नमस्ते” 😀',
        category: 'grammar',
        skill: 'speaking',
      },
    ]);
    expect((await phone.sync.syncNow()).pending).toBe(0);
    expect((await laptop.sync.syncNow()).pending).toBe(0);
    expect((await phone.sync.syncNow()).pending).toBe(0);

    const phoneView = await view(phone);
    const laptopView = await view(laptop);
    expect(laptopView).toEqual(phoneView);
    const everything: LearnEvent[] = [...guestEvents, ...onPhone, ...onLaptop];
    expect(await phone.events.count()).toBe(everything.length);
    expect(await laptop.events.count()).toBe(everything.length);
    expect(new Set(await serverRows(account.id))).toEqual(new Set(ids(everything)));
    // Events survive the trip byte for byte.
    for (const event of everything)
      expect([...phoneView.es, ...phoneView.fr, ...laptopView.es]).toContainEqual(event);

    // Syncing again changes nothing anywhere.
    await phone.sync.syncNow();
    await laptop.sync.syncNow();
    expect(await view(phone)).toEqual(phoneView);
    expect(await serverRows(account.id)).toHaveLength(everything.length);

    // A device that joins much later gets the same log.
    const tablet = device('tablet');
    await tablet.auth.signIn(email, PASSWORD);
    await tablet.sync.syncNow();
    expect(await view(tablet)).toEqual(phoneView);

    // Someone else signing in on the laptop sees none of it, and adds nothing to it.
    await laptop.auth.signOut();
    await laptop.sync.ready();
    const other = await laptop.auth.signUp(randomEmail(), PASSWORD);
    await laptop.events.append([encounter('es:lex:otro')]);
    expect(await laptop.sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect((await laptop.events.all('es')).map((e) => (e as { itemId?: string }).itemId)).toEqual([
      'es:lex:otro',
    ]);
    expect(await serverRows(other.id)).toHaveLength(1);
    expect(await serverRows(account.id)).toHaveLength(everything.length);

    // Deleting the account from the phone removes it everywhere.
    await phone.auth.deleteAccount(PASSWORD);
    expect(await serverRows(account.id)).toEqual([]);
    expect(await phone.auth.current()).toBeNull();
    expect((await tablet.sync.syncNow()).state).toBe('signed-out');
    expect(await tablet.auth.current()).toBeNull();
    expect(await serverRows(other.id)).toHaveLength(1);
  });
});
