import { afterEach, describe, expect, it } from 'vitest';
import type { LearnEvent } from '@/contracts/learner';
import { pwaOptions } from '@/app/pwa';
import { DEFAULT_DB_NAME as LLM_DB_NAME, createIndexedDbStorage } from '@/llm/storage';
import { createAuthClient } from './auth-client';
import { createEventStore } from './event-store';
import type { LocalEventStore } from './event-store';
import {
  DEVICE_STORAGE,
  EXPORT_FORMAT,
  IMPORT_MAX_BYTES,
  ImportError,
  createDataPortability,
} from './portability';
import type { ExportFile } from './portability';
import { createSyncEngine } from './sync-engine';
import {
  FakeApi,
  encounter,
  freshDbName,
  ids,
  manualTimers,
  profileSet,
  remoteEvent,
} from './test-utils';

const closers: Array<() => void> = [];
function open(name = freshDbName()): LocalEventStore {
  const store = createEventStore({ name });
  closers.push(() => store.close());
  return store;
}

afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A device with some history in two languages plus account-level preferences. */
async function studied(store = open()) {
  const events = [
    ...(await store.append([profileSet('activeLang', 'es', { ts: 10 })])),
    ...(await store.append([
      encounter('es:lex:hola', { ts: 20 }),
      encounter('es:lex:agua', { ts: 30 }),
    ])),
    ...(await store.append([encounter('fr:lex:eau', { lang: 'fr', ts: 40 })])),
    ...(await store.append([
      {
        type: 'error.logged',
        lang: 'es',
        ts: 50,
        said: 'yo sabo',
        corrected: 'yo sé',
        note: '“नमस्ते” 😀',
        category: 'grammar',
        skill: 'speaking',
      },
    ])),
  ];
  return { store, events };
}

const fileOf = (content: unknown) =>
  new Blob([typeof content === 'string' ? content : JSON.stringify(content)], {
    type: 'application/json',
  });

async function importError(run: Promise<unknown>): Promise<ImportError> {
  try {
    await run;
  } catch (err) {
    expect(err).toBeInstanceOf(ImportError);
    return err as ImportError;
  }
  throw new Error('expected the import to fail');
}

describe('export', () => {
  it('writes every event of the learner — all languages and account-level — as one JSON document', async () => {
    const { store, events } = await studied();
    const blob = await createDataPortability({
      events: store,
      now: () => Date.UTC(2027, 0, 2, 3, 4, 5),
    }).exportAll();

    expect(blob.type).toBe('application/json');
    const file = JSON.parse(await blob.text()) as ExportFile;
    expect(file.format).toBe(EXPORT_FORMAT);
    expect(file.format).toBe('continuo-export');
    expect(file.version).toBe(1);
    expect(file.exportedAt).toBe('2027-01-02T03:04:05.000Z');
    expect(file.events).toEqual(events);
    expect(Object.keys(file).sort()).toEqual(['events', 'exportedAt', 'format', 'version']);
  });

  it('contains only the current learner’s events', async () => {
    const store = open();
    await store.setOwner('alice');
    await store.append([encounter('alice')]);
    await store.setOwner('bob');
    const [bobs] = await store.append([encounter('bob')]);

    const file = JSON.parse(
      await (await createDataPortability({ events: store }).exportAll()).text(),
    ) as ExportFile;
    expect(ids(file.events)).toEqual([bobs!.id]);
  });

  it('exports an empty log as a valid file', async () => {
    const portability = createDataPortability({ events: open() });
    const blob = await portability.exportAll();
    expect(await portability.importAll(blob)).toEqual({ added: 0, total: 0 });
  });
});

describe('import', () => {
  it('round-trips: another device ends up with the same log, ids, times and devices intact', async () => {
    const { store: phone, events } = await studied();
    const laptop = open();
    const seen: LearnEvent[] = [];
    laptop.subscribe((added) => seen.push(...added));

    const file = await createDataPortability({ events: phone }).exportAll();
    const result = await createDataPortability({ events: laptop }).importAll(file);

    expect(result).toEqual({ added: events.length, total: events.length });
    for (const lang of ['es', 'fr', null] as const)
      expect(await laptop.all(lang)).toEqual(await phone.all(lang));
    expect(await laptop.exportEvents()).toEqual(events);
    expect(seen).toEqual(events);
    // They kept the phone's device id; this device still has its own.
    expect(new Set((await laptop.exportEvents()).map((e) => e.device))).toEqual(
      new Set([await phone.deviceId()]),
    );
    expect(await laptop.deviceId()).not.toBe(await phone.deviceId());
    // …and they are waiting to be pushed.
    expect(await laptop.pendingCount()).toBe(events.length);
  });

  it('is a set union: repeating it, or importing overlapping files, adds nothing twice', async () => {
    const { store: phone, events } = await studied();
    const laptop = open();
    const [own] = await laptop.append([encounter('es:lex:pan', { ts: 25 })]);
    const portability = createDataPortability({ events: laptop });
    const file = await createDataPortability({ events: phone }).exportAll();

    expect(await portability.importAll(file)).toEqual({
      added: events.length,
      total: events.length,
    });
    expect(await portability.importAll(file)).toEqual({ added: 0, total: events.length });
    expect(await laptop.count()).toBe(events.length + 1);

    // A later export from the phone, with two more events and one listed twice.
    const more = await phone.append([
      encounter('es:lex:sol', { ts: 60 }),
      encounter('es:lex:luna', { ts: 70 }),
    ]);
    const later = JSON.parse(
      await (await createDataPortability({ events: phone }).exportAll()).text(),
    ) as ExportFile;
    later.events.push(later.events[0]!);
    expect(await portability.importAll(fileOf(later))).toEqual({
      added: 2,
      total: events.length + 2,
    });

    expect(ids(await laptop.all('es'))).toEqual(
      ids([events[0]!, events[1]!, own!, events[2]!, events[4]!, ...more]),
    );
  });

  it('carries imported events to the learner’s server once the device is signed in', async () => {
    const { store: phone, events } = await studied();
    const file = await createDataPortability({ events: phone }).exportAll();

    const api = new FakeApi();
    const timers = manualTimers();
    const laptop = open();
    const auth = createAuthClient({ fetch: api.fetch, storage: null });
    const sync = createSyncEngine({
      events: laptop,
      auth,
      fetch: api.fetch,
      listen: false,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
    });
    closers.push(
      () => sync.dispose(),
      () => auth.close(),
    );
    const account = await auth.signUp('ada@example.test', 'a long password');
    await sync.syncNow();

    await createDataPortability({ events: laptop }).importAll(file);
    expect(await sync.syncNow()).toMatchObject({ state: 'idle', pending: 0 });
    expect(new Set(ids(api.log(account.id)))).toEqual(new Set(ids(events)));
  });

  it('imports into one account even when another account on this device has the same events', async () => {
    const store = open();
    const portability = createDataPortability({ events: store });
    await store.setOwner('old-account');
    const { events } = await studied(store);
    const file = await portability.exportAll();

    // A new account on the same device (say, after moving to a new server).
    await store.setOwner(null);
    await store.setOwner('new-account');
    expect(await portability.importAll(file)).toEqual({
      added: events.length,
      total: events.length,
    });
    expect(await store.exportEvents()).toEqual(events);
    await store.setOwner('old-account');
    expect(await store.count()).toBe(events.length);
  });

  it('accepts ids in any letter case as the same id', async () => {
    const store = open();
    const event = remoteEvent(0xabc);
    const portability = createDataPortability({ events: store });
    const file = {
      format: EXPORT_FORMAT,
      version: 1,
      exportedAt: 'x',
      events: [{ ...event, id: event.id.toUpperCase() }],
    };
    expect(await portability.importAll(fileOf(file))).toEqual({ added: 1, total: 1 });
    expect(await portability.importAll(fileOf({ ...file, events: [event] }))).toEqual({
      added: 0,
      total: 1,
    });
    expect(await store.exportEvents()).toEqual([event]);
  });

  it('refuses a corrupt or foreign file and imports nothing from it', async () => {
    const { store, events } = await studied();
    const portability = createDataPortability({ events: store });
    const good = JSON.parse(await (await portability.exportAll()).text()) as ExportFile;
    const extra = remoteEvent(1);

    const cases: Array<[string, unknown, ImportError['code']]> = [
      ['not JSON', '{"format": "continuo-export", "events": [', 'not_json'],
      ['truncated', JSON.stringify(good).slice(0, -20), 'not_json'],
      ['empty', '', 'not_json'],
      ['an array', [extra], 'not_an_export'],
      ['null', 'null', 'not_an_export'],
      ['another app’s file', { format: 'anki', version: 1, events: [extra] }, 'not_an_export'],
      ['no version', { format: EXPORT_FORMAT, events: [extra] }, 'not_an_export'],
      ['a newer version', { ...good, version: 2, events: [extra] }, 'newer_version'],
      ['no events', { format: EXPORT_FORMAT, version: 1 }, 'damaged'],
      ['events not a list', { ...good, events: { 0: extra } }, 'damaged'],
      [
        'an event without an id',
        { ...good, events: [extra, { ...extra, id: undefined }] },
        'damaged',
      ],
      [
        'an event with a bad id',
        { ...good, events: [extra, { ...extra, id: 'not-a-uuid' }] },
        'damaged',
      ],
      [
        'an event with a bad time',
        { ...good, events: [extra, { ...remoteEvent(2), ts: 'yesterday' }] },
        'damaged',
      ],
      [
        'an event for an unknown language',
        { ...good, events: [extra, { ...remoteEvent(2), lang: 'xx' }] },
        'damaged',
      ],
      ['an event that is not an object', { ...good, events: [extra, 'event'] }, 'damaged'],
    ];
    for (const [name, content, code] of cases) {
      const error = await importError(portability.importAll(fileOf(content)));
      expect(error.code, name).toBe(code);
      expect(error.message.length, name).toBeGreaterThan(10);
    }
    // All or nothing: not even the valid events of a damaged file got in.
    expect(await store.exportEvents()).toEqual(events);
  });

  it('refuses a file over the size cap without reading it', async () => {
    const store = open();
    let read = false;
    const huge = {
      size: IMPORT_MAX_BYTES + 1,
      text: async () => {
        read = true;
        return '{}';
      },
    } as unknown as Blob;
    expect((await importError(createDataPortability({ events: store }).importAll(huge))).code).toBe(
      'too_large',
    );
    expect(read).toBe(false);
  });
});

describe('erase', () => {
  function fakeCaches(names: string[]) {
    const held = new Set(names);
    return { held, keys: async () => [...held], delete: async (name: string) => held.delete(name) };
  }

  it('knows where the other modules keep their data', () => {
    // If either of these fails, a module moved its storage: update DEVICE_STORAGE to match.
    expect(DEVICE_STORAGE.databases).toContain(LLM_DB_NAME);
    const caches = (pwaOptions.workbox?.runtimeCaching ?? []).map(
      (rule) => rule.options?.cacheName ?? '',
    );
    for (const prefix of DEVICE_STORAGE.cachePrefixes)
      expect(
        caches.some((name) => name.startsWith(prefix)),
        prefix,
      ).toBe(true);
  });

  it('removes the learning record, saved keys, downloaded packs and preferences — and nothing else', async () => {
    // The learning record: two accounts and a guest on this device.
    const store = open();
    await store.append([encounter('guest')]);
    await store.setOwner('alice');
    await store.append([encounter('alice')]);
    await store.setSyncState('alice', { cursor: '7', lastSyncedAt: 1 });
    await store.setOwner(null);
    await store.append([encounter('guest again')]);
    await store.setOwner('bob');
    await store.append([encounter('bob')]);
    const device = await store.deviceId();
    const reloads: unknown[] = [];
    store.subscribe((added) => reloads.push(added));

    // The model key vault (src/llm).
    const vault = createIndexedDbStorage(LLM_DB_NAME);
    await vault.set('secrets', 'openrouter', { key: 'sk-or-secret' });
    await vault.set('connections', 'c1', { baseUrl: 'https://box.ts.net/v1' });

    // Something that is not ours.
    const foreign = createIndexedDbStorage('someone-elses-database');
    await foreign.set('meta', 'k', 'kept');

    const caches = fakeCaches([
      'packs-v1',
      'media-v1',
      'fonts-v1',
      'workbox-precache-v2-https://app/',
    ]);
    localStorage.setItem('continuo.a11y.v1', '{"theme":"dark"}');
    localStorage.setItem('continuo.account.v1', '{"id":"bob","email":"b@example.test"}');
    localStorage.setItem('continuo.server.v1', '{"sync":true}');
    localStorage.setItem('unrelated', 'kept');
    sessionStorage.setItem('continuo.install.session', '1');
    sessionStorage.setItem('unrelated', 'kept');

    await createDataPortability({ events: store, caches }).eraseDevice();

    // Events of every owner are gone, and the device starts over as a fresh guest.
    expect(await store.owner()).toBeNull();
    expect(await store.count()).toBe(0);
    for (const owner of ['alice', 'bob']) {
      await store.setOwner(owner);
      expect(await store.count(), owner).toBe(0);
      expect(await store.syncState(owner)).toEqual({ cursor: null, lastSyncedAt: null });
    }
    await store.setOwner(null);
    expect(await store.count()).toBe(0);
    expect(await store.deviceId()).not.toBe(device);
    expect(reloads).toContainEqual([]);

    // Keys and connections are gone; a fresh vault is empty.
    const names = (await indexedDB.databases()).map((db) => db.name);
    expect(names).not.toContain(LLM_DB_NAME);
    expect(await createIndexedDbStorage(LLM_DB_NAME).all('secrets')).toEqual([]);
    expect(await createIndexedDbStorage(LLM_DB_NAME).all('connections')).toEqual([]);

    // Packs and media are gone; the app shell and fonts stay so the app still opens.
    expect([...caches.held].sort()).toEqual(['fonts-v1', 'workbox-precache-v2-https://app/']);

    // Preferences are gone; other people's keys and databases are not.
    expect(Object.keys(localStorage).filter((key) => key.startsWith('continuo'))).toEqual([]);
    expect(localStorage.getItem('unrelated')).toBe('kept');
    expect(sessionStorage.getItem('continuo.install.session')).toBeNull();
    expect(sessionStorage.getItem('unrelated')).toBe('kept');
    expect(await foreign.get('meta', 'k')).toBe('kept');

    localStorage.removeItem('unrelated');
    sessionStorage.removeItem('unrelated');
  });

  it('also finds databases the app added later under its prefix', async () => {
    const later = createIndexedDbStorage('continuo-something-new');
    await later.set('meta', 'k', 'v');
    await createDataPortability({ events: open(), caches: fakeCaches([]) }).eraseDevice();
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain(
      'continuo-something-new',
    );
  });

  it('says what it could not erase instead of pretending', async () => {
    const store = open();
    await store.append([encounter('a')]);
    const caches = {
      keys: async () => {
        throw new Error('storage is locked');
      },
      delete: async () => true,
    };
    await expect(createDataPortability({ events: store, caches }).eraseDevice()).rejects.toThrow(
      /downloaded packs and media.*storage is locked/,
    );
    // Everything else was still erased.
    expect(await store.count()).toBe(0);
  });
});
