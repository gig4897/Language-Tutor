import { describe, expect, it } from 'vitest';
import type { DictEntry, LexEntry, SlangEntry } from '@/contracts/content';
import { dictKey, PACK_PATHS, shardOf } from '@/contracts/dict-key';
import type { LangCode } from '@/contracts/languages';
import { readingsOf } from './core';
import { ContentError, isContentError } from './errors';
import { makeLexEntry } from './memory';
import { createContentRepo } from './repo';

/* ───────────── a fake static host ───────────── */

type Body = unknown | (() => Response | Promise<Response>);

function host(files: Record<string, Body>) {
  const requests: string[] = [];
  const inits: Array<RequestInit | undefined> = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push(url);
    inits.push(init);
    await Promise.resolve(); // let concurrent callers pile up
    if (!(url in files)) return new Response('not found', { status: 404 });
    const body = files[url];
    if (typeof body === 'function') return (body as () => Response | Promise<Response>)();
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const count = (url: string) => requests.filter((r) => r === url).length;
  return { fetch: fetchFn, requests, inits, count, files };
}

const SHARDS = 4;
const lexiconEs: LexEntry[] = [
  makeLexEntry('es', 'de', 'prep', 1, 'of'),
  makeLexEntry('es', 'como', 'conj', 20, ['like', 'as']),
  makeLexEntry('es', 'comer', 'verb', 300, 'to eat', { forms: ['como', 'come', 'comió'], ipa: '/koˈmeɾ/' }),
  makeLexEntry('es', 'casa', 'noun', 100, 'house', { forms: ['casas'], gender: 'f' }),
  makeLexEntry('es', 'canción', 'noun', 1200, 'song', { forms: ['canciones'] }),
];

function shardFiles(lang: LangCode, entries: DictEntry[], shards = SHARDS): Record<string, Record<string, DictEntry[]>> {
  const out: Record<string, Record<string, DictEntry[]>> = {};
  for (let n = 0; n < shards; n++) out[PACK_PATHS.dictShard(lang, n)] = {};
  for (const entry of entries) {
    const key = dictKey(lang, entry.headword);
    const shard = out[PACK_PATHS.dictShard(lang, shardOf(key, shards))] as Record<string, DictEntry[]>;
    (shard[key] ??= []).push(entry);
  }
  return out;
}

const dictEs: DictEntry[] = [
  { headword: 'comer', pos: 'verb', glosses: ['to eat', 'to have lunch', 'to capture (a piece)'], rank: 300 },
  { headword: 'comer', pos: 'noun', glosses: ['eating'], gender: 'm' },
  { headword: 'comieron', pos: 'verb', glosses: ['third-person plural preterite indicative of comer'], formOf: 'comer' },
  { headword: 'cantaré', pos: 'verb', glosses: ['first-person singular future indicative of cantar'], formOf: 'cantar' },
  { headword: 'cantar', pos: 'verb', glosses: ['to sing'], rank: 800 },
  { headword: 'cantar', pos: 'noun', glosses: ['song, chant'] },
  { headword: 'como', pos: 'verb', glosses: ['first-person singular present indicative of comer'], formOf: 'comer' },
  { headword: 'como', pos: 'adv', glosses: ['how', 'about, approximately'] },
  { headword: 'zarzuela', pos: 'noun', glosses: ['zarzuela (Spanish operetta)'], gender: 'f' },
];

const manifestEs = {
  lang: 'es', version: '1', generatedAt: '2026-12-27T00:00:00Z', lexicon: { file: 'lexicon.json', entries: lexiconEs.length },
  dict: { shards: SHARDS, dir: 'dict', entries: dictEs.length }, authored: {}, sources: [{ name: 'Test', url: 'https://example.org', license: 'CC0', retrieved: '2026-12-27' }],
};
const lexiconPack = (lang: LangCode, entries: LexEntry[]) => ({ lang, version: '1', generatedAt: '2026-12-27T00:00:00Z', sources: [], entries });

function esHost(extra: Record<string, Body> = {}) {
  return host({
    [PACK_PATHS.manifest('es')]: manifestEs,
    [PACK_PATHS.lexicon('es')]: lexiconPack('es', lexiconEs),
    ...shardFiles('es', dictEs),
    ...extra,
  });
}

const slang = (slug: string, reviewBy: string): SlangEntry => ({
  id: `slang:es:${slug}`, term: slug, meaning: 'cool', register: 'slang', offensiveness: 0, regions: ['MX'], usage: 'Among friends.',
  example: { text: '¡Qué padre!', en: 'How cool!' }, sources: ['https://example.org/a', 'https://example.org/b'], asOf: '2026-06-01', reviewBy, minCefr: 'A2',
});

const head = (entries: DictEntry[]) => entries.map((e) => `${e.headword}|${e.pos}${e.formOf ? `→${e.formOf}` : ''}`);

/* ───────────── tests ───────────── */

describe('createContentRepo: loading', () => {
  it('fetches the lexicon once from its stable URL with a plain GET, then serves it from memory', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    const first = await repo.lexicon('es');
    const second = await repo.lexicon('es');
    expect(first).toHaveLength(lexiconEs.length);
    expect(second).toBe(first);
    expect(h.requests).toEqual(['/packs/es/lexicon.json']);
    expect(h.inits[0]).toBeUndefined();
  });

  it('de-duplicates requests that are in flight', async () => {
    const h = esHost({ [PACK_PATHS.authored('es', 'grammar')]: [{ id: 'gram:es:ser-vs-estar' }] });
    const repo = createContentRepo({ fetch: h.fetch });
    const results = await Promise.all([repo.lexicon('es'), repo.lexicon('es'), repo.grammar('es'), repo.grammar('es'), repo.lexicon('es')]);
    expect(results[0]).toBe(results[1]);
    expect(results[2]).toBe(results[3]);
    expect(h.count('/packs/es/lexicon.json')).toBe(1);
    expect(h.count('/packs/es/authored/grammar.json')).toBe(1);
  });

  it('keeps languages apart', async () => {
    const h = host({
      [PACK_PATHS.lexicon('es')]: lexiconPack('es', lexiconEs),
      [PACK_PATHS.lexicon('fr')]: lexiconPack('fr', [makeLexEntry('fr', 'maison', 'noun', 100, 'house')]),
    });
    const repo = createContentRepo({ fetch: h.fetch });
    expect((await repo.lexicon('fr')).map((e) => e.lemma)).toEqual(['maison']);
    expect(await repo.lexicon('es')).toHaveLength(lexiconEs.length);
    expect(h.requests).toEqual(['/packs/fr/lexicon.json', '/packs/es/lexicon.json']);
  });

  it('prefixes a base URL without doubling slashes', async () => {
    const h = host({ '/app/packs/es/lexicon.json': lexiconPack('es', lexiconEs) });
    await createContentRepo({ fetch: h.fetch, baseUrl: '/app/' }).lexicon('es');
    expect(h.requests).toEqual(['/app/packs/es/lexicon.json']);
  });

  it('accepts a lexicon file that is a bare array', async () => {
    const h = host({ [PACK_PATHS.lexicon('es')]: lexiconEs });
    expect(await createContentRepo({ fetch: h.fetch }).lexicon('es')).toHaveLength(lexiconEs.length);
  });

  it('exposes the manifest for attribution, or null when there is none', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    expect((await repo.manifest('es'))?.sources[0]?.license).toBe('CC0');
    expect(await repo.manifest('fr')).toBeNull();
  });
});

describe('createContentRepo: missing and broken files', () => {
  it('resolves a missing authored file to an empty list and remembers that it is missing', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    expect(await repo.grammar('es')).toEqual([]);
    expect(await repo.tasks('es')).toEqual([]);
    expect(await repo.script('es')).toEqual([]);
    expect(await repo.sounds('es')).toEqual([]);
    expect(await repo.chunks('es')).toEqual([]);
    expect(await repo.culture('es')).toEqual([]);
    expect(await repo.images('es')).toEqual([]);
    expect(await repo.slang('es')).toEqual([]);
    await repo.grammar('es');
    expect(h.count('/packs/es/authored/grammar.json')).toBe(1);
  });

  it("treats the host's single-page-app fallback (index.html with status 200) as missing", async () => {
    const html = () => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    const h = host({ [PACK_PATHS.authored('es', 'tasks')]: html, [PACK_PATHS.lexicon('es')]: html, [PACK_PATHS.authored('es', 'checkpoint')]: html });
    const repo = createContentRepo({ fetch: h.fetch });
    expect(await repo.tasks('es')).toEqual([]);
    await expect(repo.lexicon('es')).rejects.toMatchObject({ name: 'ContentError', code: 'missing', lang: 'es', resource: 'lexicon' });
    await expect(repo.checkpoint('es')).rejects.toMatchObject({ code: 'missing' });
  });

  it('throws a typed error for a missing or malformed checkpoint pack', async () => {
    const h = esHost({ [PACK_PATHS.authored('fr', 'checkpoint')]: { pseudowords: 'nope' } });
    const repo = createContentRepo({ fetch: h.fetch });
    const missing = await repo.checkpoint('es').catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(ContentError);
    expect(isContentError(missing) && missing.code).toBe('missing');
    await expect(repo.checkpoint('fr')).rejects.toMatchObject({ code: 'invalid', resource: 'checkpoint' });
  });

  it('returns a well-formed checkpoint pack', async () => {
    const pack = { pseudowords: ['plonto'], imitation: [{ text: 'Hola.', en: 'Hello.', cefr: 'A1' }], prompts: [{ cefr: 'A1', en: 'Introduce yourself.' }] };
    const h = esHost({ [PACK_PATHS.authored('es', 'checkpoint')]: pack });
    expect(await createContentRepo({ fetch: h.fetch }).checkpoint('es')).toEqual(pack);
  });

  it('resolves an authored file of the wrong shape to an empty list', async () => {
    const h = esHost({ [PACK_PATHS.authored('es', 'culture')]: { not: 'a list' } });
    expect(await createContentRepo({ fetch: h.fetch }).culture('es')).toEqual([]);
  });

  it('rejects a missing or malformed lexicon with a typed error', async () => {
    const h = host({ [PACK_PATHS.lexicon('fr')]: { entries: 'nope' }, [PACK_PATHS.lexicon('pt')]: { entries: [{ lemma: 'casa' }] } });
    const repo = createContentRepo({ fetch: h.fetch });
    await expect(repo.lexicon('es')).rejects.toMatchObject({ code: 'missing' });
    await expect(repo.lexicon('fr')).rejects.toMatchObject({ code: 'invalid' });
    await expect(repo.lexicon('pt')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('does not cache a network failure: the next call tries again', async () => {
    let online = false;
    const files: Record<string, Body> = {
      [PACK_PATHS.lexicon('es')]: () => {
        if (!online) throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify(lexiconPack('es', lexiconEs)), { status: 200, headers: { 'content-type': 'application/json' } });
      },
      [PACK_PATHS.authored('es', 'tasks')]: () => (online ? new Response('[{"id":"task:es:order-coffee"}]', { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('boom', { status: 503 })),
    };
    const h = host(files);
    const repo = createContentRepo({ fetch: h.fetch });
    await expect(repo.lexicon('es')).rejects.toMatchObject({ code: 'network' });
    expect(await repo.tasks('es')).toEqual([]); // unreachable is not a crash…
    online = true;
    expect(await repo.lexicon('es')).toHaveLength(lexiconEs.length);
    expect(await repo.tasks('es')).toHaveLength(1); // …and not remembered as empty
    expect(h.count('/packs/es/lexicon.json')).toBe(2);
    expect(h.count('/packs/es/authored/tasks.json')).toBe(2);
  });
});

describe('createContentRepo: slang expiry', () => {
  it('hides entries past their review-by date', async () => {
    const entries = [slang('que-padre', '2027-06-30'), slang('guay', '2026-12-26'), slang('chido', '2026-12-27')];
    const h = esHost({ [PACK_PATHS.authored('es', 'slang')]: entries });
    const at = (iso: string) => createContentRepo({ fetch: h.fetch, now: () => Date.parse(iso) });
    expect((await at('2026-12-27T12:00:00Z').slang('es')).map((s) => s.id)).toEqual(['slang:es:que-padre', 'slang:es:chido']);
    expect((await at('2026-12-28T00:00:01Z').slang('es')).map((s) => s.id)).toEqual(['slang:es:que-padre']);
    expect(await at('2028-01-01T00:00:00Z').slang('es')).toEqual([]);
  });

  it('re-checks the date on every call without re-fetching', async () => {
    let now = Date.parse('2026-12-27T00:00:00Z');
    const h = esHost({ [PACK_PATHS.authored('es', 'slang')]: [slang('guay', '2026-12-31')] });
    const repo = createContentRepo({ fetch: h.fetch, now: () => now });
    expect(await repo.slang('es')).toHaveLength(1);
    now = Date.parse('2027-01-01T00:00:00Z');
    expect(await repo.slang('es')).toHaveLength(0);
    expect(h.count('/packs/es/authored/slang.json')).toBe(1);
  });
});

describe('createContentRepo: lookup', () => {
  it('answers from the lexicon first and merges the dictionary shard into it', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    const entries = await repo.lookup('es', 'Comer');
    expect(head(entries)).toEqual(['comer|verb', 'comer|noun']);
    expect(entries[0]).toMatchObject({ rank: 300, ipa: '/koˈmeɾ/', glosses: ['to eat', 'to have lunch', 'to capture (a piece)'] });
    expect(entries[1]).toMatchObject({ gender: 'm', glosses: ['eating'] });
  });

  it('lemmatises an inflected form through the lexicon', async () => {
    const repo = createContentRepo({ fetch: esHost().fetch });
    expect(head(await repo.lookup('es', 'casas'))).toEqual(['casa|noun']);
    expect(head(await repo.lookup('es', 'comió'))).toEqual(['comer|verb']);
  });

  it('follows formOf in the right shard and returns lemma entries before the form stub', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    expect(head(await repo.lookup('es', 'comieron'))).toEqual(['comer|verb', 'comieron|verb→comer']);
    // A lemma outside the core lexicon, reached through another shard; same part of speech only.
    expect(head(await repo.lookup('es', 'cantaré'))).toEqual(['cantar|verb', 'cantaré|verb→cantar']);
    const shardOfKey = (word: string) => PACK_PATHS.dictShard('es', shardOf(dictKey('es', word), SHARDS));
    expect(h.count(shardOfKey('cantaré'))).toBe(1);
    expect(h.count(shardOfKey('cantar'))).toBe(1);
    expect(h.count('/packs/es/manifest.json')).toBe(1);
  });

  it('puts a headword before the lemma of a homographic form, and stubs last', async () => {
    const repo = createContentRepo({ fetch: esHost().fetch });
    expect(head(await repo.lookup('es', 'como'))).toEqual(['como|conj', 'comer|verb', 'como|adv', 'como|verb→comer']);
  });

  it('lists every reading of a form in the order the dictionary gives them', async () => {
    const lexicon = [
      makeLexEntry('es', 'ser', 'verb', 3, 'to be', { forms: ['es', 'fue', 'sé'] }),
      makeLexEntry('es', 'ir', 'verb', 30, 'to go', { forms: ['va', 'fue'] }),
      makeLexEntry('es', 'saber', 'verb', 80, 'to know', { forms: ['sabe', 'sé'] }),
      makeLexEntry('es', 'vino', 'noun', 900, 'wine'),
      makeLexEntry('es', 'venir', 'verb', 60, 'to come', { forms: ['viene'] }),
    ];
    const dict: DictEntry[] = [
      { headword: 'sé', pos: 'verb', glosses: ['first-person singular present of saber'], formOf: 'saber' },
      { headword: 'sé', pos: 'verb', glosses: ['second-person singular imperative of ser'], formOf: 'ser' },
      { headword: 'sé', pos: 'intj', glosses: ['yes'] },
      { headword: 'fue', pos: 'verb', glosses: ['third-person singular preterite of ir'], formOf: 'ir' },
      { headword: 'fue', pos: 'verb', glosses: ['third-person singular preterite of ser'], formOf: 'ser' },
      { headword: 'vino', pos: 'noun', glosses: ['wine'], rank: 900 },
      { headword: 'vino', pos: 'verb', glosses: ['third-person singular preterite of venir'], formOf: 'venir' },
    ];
    const h = host({ [PACK_PATHS.manifest('es')]: manifestEs, [PACK_PATHS.lexicon('es')]: lexiconPack('es', lexicon), ...shardFiles('es', dict) });
    const repo = createContentRepo({ fetch: h.fetch });
    // The lexicon alone would put ser first (rank 3); the dictionary says saber.
    expect(head(await repo.lookup('es', 'sé'))).toEqual(['saber|verb', 'ser|verb', 'sé|intj', 'sé|verb→saber', 'sé|verb→ser']);
    expect(head(await repo.lookup('es', 'fue'))).toEqual(['ir|verb', 'ser|verb', 'fue|verb→ir', 'fue|verb→ser']);
    // A lemma whose trimmed form list does not have the form is still found through the dictionary.
    expect(head(await repo.lookup('es', 'vino'))).toEqual(['vino|noun', 'venir|verb', 'vino|verb→venir']);
    // A form the dictionary says nothing about keeps the lexicon's own order.
    expect(head(await repo.lookup('es', 'es'))).toEqual(['ser|verb']);
  });

  it('keeps vowelled Arabic homographs apart, though they share a key', async () => {
    const lexicon = [
      makeLexEntry('ar', 'سُوق', 'noun', 1506, 'market', { rom: 'sūq' }),
      makeLexEntry('ar', 'سَاق', 'noun', 2951, 'leg', { rom: 'sāq' }),
      makeLexEntry('ar', 'سَاقٍ', 'noun', 1350, 'cupbearer', { rom: 'sāqin' }),
    ];
    const h = host({
      [PACK_PATHS.lexicon('ar')]: lexiconPack('ar', lexicon),
      [PACK_PATHS.manifest('ar')]: { ...manifestEs, lang: 'ar', dict: { shards: 1, dir: 'dict', entries: 5 } },
      [PACK_PATHS.dictShard('ar', 0)]: {
        سوق: [
          { headword: 'سُوق', pos: 'noun', glosses: ['market', 'bazaar'], rom: 'sūq', rank: 1506 },
          { headword: 'سَوْق', pos: 'noun', glosses: ['driving'], rom: 'sawq' },
          { headword: 'سوق', pos: 'noun', glosses: ['plural of سَاق'], formOf: 'سَاق', rom: 'sūq' },
        ],
        ساق: [
          { headword: 'سَاق', pos: 'noun', glosses: ['leg', 'shank'], rom: 'sāq', rank: 2951 },
          { headword: 'سَاقٍ', pos: 'noun', glosses: ['cupbearer'], rom: 'sāqin', rank: 1350 },
        ],
      },
    });
    const repo = createContentRepo({ fetch: h.fetch });
    const entries = await repo.lookup('ar', 'سوق');
    expect(head(entries)).toEqual(['سُوق|noun', 'سَوْق|noun', 'سَاق|noun', 'سوق|noun→سَاق']);
    expect(entries[0]?.glosses).toEqual(['market', 'bazaar']); // "driving" is another word
    expect(entries[2]?.glosses).toEqual(['leg', 'shank']); // …and the plural is of the leg, not the cupbearer
  });

  it('answers the readings of a form from the lexicon and one shard', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    const readings = readingsOf(repo);
    expect(readings).toBeTypeOf('function');
    // Same readings as lookup, but cantar (outside the core lexicon) is not fetched from its shard.
    expect(head((await readings?.('es', 'como')) ?? [])).toEqual(['como|conj', 'comer|verb', 'como|adv', 'como|verb→comer']);
    expect(head((await readings?.('es', 'cantaré')) ?? [])).toEqual(['cantaré|verb→cantar']);
    const shardOfKey = (word: string) => PACK_PATHS.dictShard('es', shardOf(dictKey('es', word), SHARDS));
    if (shardOfKey('cantar') !== shardOfKey('cantaré')) expect(h.count(shardOfKey('cantar'))).toBe(0);
    expect(await readings?.('es', 'xyzzy')).toEqual([]);
    // A copy with another lookup is another repo: it has no such shortcut.
    expect(readingsOf({ ...repo, lookup: async () => [] })).toBeUndefined();
  });

  it('finds words that are only in the wider dictionary', async () => {
    const repo = createContentRepo({ fetch: esHost().fetch });
    expect(await repo.lookup('es', 'Zarzuela')).toEqual([{ headword: 'zarzuela', pos: 'noun', glosses: ['zarzuela (Spanish operetta)'], gender: 'f' }]);
  });

  it('gives a second chance without accents only when nothing else matched', async () => {
    const repo = createContentRepo({ fetch: esHost().fetch });
    expect(head(await repo.lookup('es', 'cancion'))).toEqual(['canción|noun']);
    expect(await repo.lookup('es', 'xyzzy')).toEqual([]);
    expect(await repo.lookup('es', '   ')).toEqual([]);
  });

  it('takes apart several words written as one, rarest first', async () => {
    const lexicon = [
      makeLexEntry('fr', 'le', 'det', 1, 'the', { forms: ['la', 'les'] }),
      makeLexEntry('fr', 'homme', 'noun', 120, 'man'),
      makeLexEntry('fr', 'que', 'conj', 10, 'that'),
    ];
    const h = host({ [PACK_PATHS.lexicon('fr')]: lexiconPack('fr', lexicon) });
    const repo = createContentRepo({ fetch: h.fetch });
    expect(head(await repo.lookup('fr', "l'homme"))).toEqual(['homme|noun', 'le|det']);
    expect(head(await repo.lookup('fr', 'L’homme'))).toEqual(['homme|noun', 'le|det']);
    expect(head(await repo.lookup('fr', 'homme que'))).toEqual(['homme|noun', 'que|conj']);
    expect(head(await repo.lookup('fr', "qu'homme"))).toEqual(['homme|noun', 'que|conj']);
    expect(await repo.lookup('fr', "l'xyz")).toEqual([]);
  });

  it('does not let callers corrupt the cache', async () => {
    const repo = createContentRepo({ fetch: esHost().fetch });
    const first = await repo.lookup('es', 'zarzuela');
    (first[0] as DictEntry).glosses.push('mutated');
    expect((await repo.lookup('es', 'zarzuela'))[0]?.glosses).toEqual(['zarzuela (Spanish operetta)']);
  });

  it('caches shards and de-duplicates shard requests in flight', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    await Promise.all([repo.lookup('es', 'zarzuela'), repo.lookup('es', 'zarzuela'), repo.lookup('es', 'ZARZUELA')]);
    await repo.lookup('es', 'zarzuela');
    expect(h.count(PACK_PATHS.dictShard('es', shardOf('zarzuela', SHARDS)))).toBe(1);
  });

  it('evicts the least recently used shard beyond the limit', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch, maxShards: 1 });
    const words = ['zarzuela', 'cantar', 'comieron', 'como'];
    const other = words.find((w) => shardOf(dictKey('es', w), SHARDS) !== shardOf('zarzuela', SHARDS)) as string;
    await repo.lookup('es', 'zarzuela');
    await repo.lookup('es', other);
    await repo.lookup('es', 'zarzuela');
    expect(h.count(PACK_PATHS.dictShard('es', shardOf('zarzuela', SHARDS)))).toBe(2);
  });

  it('still answers from the lexicon when there is no manifest, or the shard cannot be fetched', async () => {
    const noManifest = host({ [PACK_PATHS.lexicon('es')]: lexiconPack('es', lexiconEs) });
    expect(head(await createContentRepo({ fetch: noManifest.fetch }).lookup('es', 'casas'))).toEqual(['casa|noun']);
    const broken = host({
      [PACK_PATHS.lexicon('es')]: lexiconPack('es', lexiconEs),
      [PACK_PATHS.manifest('es')]: manifestEs,
      ...Object.fromEntries(Array.from({ length: SHARDS }, (_, n) => [PACK_PATHS.dictShard('es', n), () => new Response('oops', { status: 500 })])),
    });
    const repo = createContentRepo({ fetch: broken.fetch });
    expect(head(await repo.lookup('es', 'casas'))).toEqual(['casa|noun']);
    expect(await repo.lookup('es', 'zarzuela')).toEqual([]);
  });

  it('still answers from the dictionary when the lexicon is missing', async () => {
    const h = host({ [PACK_PATHS.manifest('es')]: manifestEs, ...shardFiles('es', dictEs) });
    expect(head(await createContentRepo({ fetch: h.fetch }).lookup('es', 'cantaré'))).toEqual(['cantar|verb', 'cantaré|verb→cantar']);
  });

  it('normalises shard keys with dictKey, whatever the pipeline wrote', async () => {
    const lexicon = [makeLexEntry('ar', 'بَيْت', 'noun', 200, 'house', { rom: 'bayt' })];
    const key = dictKey('ar', 'كُتُب');
    const h = host({
      [PACK_PATHS.lexicon('ar')]: lexiconPack('ar', lexicon),
      [PACK_PATHS.manifest('ar')]: { ...manifestEs, lang: 'ar', dict: { shards: 1, dir: 'dict', entries: 1 } },
      [PACK_PATHS.dictShard('ar', 0)]: { 'كُتُب': [{ headword: 'كُتُب', pos: 'noun', glosses: ['books'], formOf: 'كِتَاب', rom: 'kutub' }] },
    });
    const repo = createContentRepo({ fetch: h.fetch });
    expect(key).toBe('كتب');
    expect(head(await repo.lookup('ar', 'كتب'))).toEqual(['كُتُب|noun→كِتَاب']);
    // Nothing lists البيت as such: the last resort takes the article off.
    expect(head(await repo.lookup('ar', 'البَيْت'))).toEqual(['بَيْت|noun']);
    expect(head(await repo.lookup('ar', 'وبيتهم'))).toEqual(['بَيْت|noun']);
    expect(head(await repo.lookup('ar', 'بيت'))).toEqual(['بَيْت|noun']);
  });
});

describe('createContentRepo: search', () => {
  it('searches the lexicon without touching the dictionary when it has a strong match', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    expect(head(await repo.search('es', 'comer'))).toEqual(['comer|verb']);
    expect(head(await repo.search('es', 'eat'))).toEqual(['comer|verb']);
    // An English query may read the manifest (does the pack have a reverse index?), never a dictionary shard.
    expect(h.requests).toEqual(['/packs/es/lexicon.json', '/packs/es/manifest.json']);
  });

  it('adds an exact dictionary match for a full word the lexicon lacks', async () => {
    const h = esHost();
    const repo = createContentRepo({ fetch: h.fetch });
    expect(head(await repo.search('es', 'zarzuela'))).toEqual(['zarzuela|noun']);
    expect(head(await repo.search('es', 'cantaré'))).toEqual(['cantar|verb', 'cantaré|verb→cantar']);
  });

  it('reads one reverse-index shard for an English query, only when the manifest has an index', async () => {
    const shards = 2;
    const url = PACK_PATHS.enIndexShard('es', shardOf('swan', shards));
    const files = { [url]: { swan: [{ headword: 'cisne', pos: 'noun', glosses: ['swan'] }] } };
    const without = esHost(files);
    expect(await createContentRepo({ fetch: without.fetch }).search('es', 'swan')).toEqual([]);
    expect(without.count(url)).toBe(0);
    const h = esHost({ ...files, [PACK_PATHS.manifest('es')]: { ...manifestEs, enIndex: { shards, dir: 'en', keys: 1 } } });
    const repo = createContentRepo({ fetch: h.fetch });
    expect((await repo.search('es', 'swan')).map((e) => e.headword)).toEqual(['cisne']);
    await repo.search('es', 'swan');
    expect(h.count(url)).toBe(1);
  });

  it('respects the limit and ignores empty queries', async () => {
    const repo = createContentRepo({ fetch: esHost().fetch });
    expect(await repo.search('es', 'c', 2)).toHaveLength(2);
    expect(await repo.search('es', '  ')).toEqual([]);
    expect(await repo.search('es', 'casa', 0)).toEqual([]);
  });
});
