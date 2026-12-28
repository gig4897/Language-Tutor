import { describe, expect, it } from 'vitest';
import { zLexEntry, zPackManifest, type DictEntry } from '@/contracts/content';
import { readingsOf } from './core';
import { isContentError } from './errors';
import { createMemoryContentRepo, makeLexEntry } from './memory';

describe('createMemoryContentRepo', () => {
  const repo = createMemoryContentRepo(
    {
      es: {
        lexicon: [makeLexEntry('es', 'comer', 'verb', 300, 'to eat', { forms: ['como', 'comió'] }), makeLexEntry('es', 'casa', 'noun', 100, 'house')],
        dict: {
          Cantaré: [{ headword: 'cantaré', pos: 'verb', glosses: ['I will sing'], formOf: 'cantar' }],
          cantar: [{ headword: 'cantar', pos: 'verb', glosses: ['to sing'] }],
        },
        grammar: [],
        slang: [
          {
            id: 'slang:es:guay', term: 'guay', meaning: 'cool', register: 'slang', offensiveness: 0, regions: ['ES'], usage: 'Informal.',
            example: { text: '¡Qué guay!', en: 'How cool!' }, sources: ['https://example.org/1', 'https://example.org/2'], asOf: '2026-06-01', reviewBy: '2027-01-01', minCefr: 'A2',
          },
        ],
      },
      fr: { dict: [{ headword: 'chat', pos: 'noun', glosses: ['cat'] }] },
    },
    { now: () => Date.parse('2026-12-27T00:00:00Z') },
  );

  it('serves the same array every time, so indexes are built once', async () => {
    expect(await repo.lexicon('es')).toBe(await repo.lexicon('es'));
    expect(await repo.lexicon('zh')).toEqual([]);
  });

  it('runs the same lookup and search as the real repo', async () => {
    expect((await repo.lookup('es', 'comió')).map((e) => e.headword)).toEqual(['comer']);
    expect((await repo.lookup('es', 'cantaré')).map((e) => e.headword)).toEqual(['cantar', 'cantaré']);
    expect((await repo.lookup('fr', 'Chat')).map((e) => e.glosses[0])).toEqual(['cat']);
    expect((await repo.search('es', 'house')).map((e) => e.headword)).toEqual(['casa']);
    expect((await repo.search('es', 'cantar')).map((e) => e.headword)).toEqual(['cantar']);
    expect(await repo.search('bn', 'কিছু')).toEqual([]);
  });

  it('applies the same authored-file policies', async () => {
    expect(await repo.tasks('es')).toEqual([]);
    expect(await repo.slang('es')).toHaveLength(1);
    const later = createMemoryContentRepo({ es: { slang: await repo.slang('es') } }, { now: () => Date.parse('2027-01-02T00:00:00Z') });
    expect(await later.slang('es')).toEqual([]);
    const error = await repo.checkpoint('es').catch((e: unknown) => e);
    expect(isContentError(error) && error.code).toBe('missing');
  });

  it('works with no data at all', async () => {
    const empty = createMemoryContentRepo();
    expect(await empty.lexicon('es')).toEqual([]);
    expect(await empty.lookup('es', 'casa')).toEqual([]);
    expect(await empty.search('es', 'casa')).toEqual([]);
    expect(await empty.images('ar')).toEqual([]);
  });
});

describe('createMemoryContentRepo: manifest and readings', () => {
  it('answers manifest() with what it was given, or null', async () => {
    const manifest = zPackManifest.parse({
      lang: 'es', version: '1', generatedAt: '2026-12-28T00:00:00Z', lexicon: { file: 'lexicon.json', entries: 0 },
      dict: { shards: 1, dir: 'dict', entries: 0 }, authored: {},
      sources: [{ name: 'Test', url: 'https://example.org', license: 'CC BY-SA 4.0', retrieved: '2026-12-27' }],
      license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', attribution: 'Test contributors',
    });
    const repo = createMemoryContentRepo({ es: { manifest } });
    expect(await repo.manifest('es')).toEqual(manifest);
    expect((await repo.manifest('es'))?.license).toBe('CC BY-SA 4.0');
    expect(await repo.manifest('fr')).toBeNull();
  });

  it('offers the same one-step readings query as the fetch-backed repo', async () => {
    const repo = createMemoryContentRepo({
      es: {
        lexicon: [makeLexEntry('es', 'ser', 'verb', 3, 'to be', { forms: ['sé'] }), makeLexEntry('es', 'saber', 'verb', 80, 'to know', { forms: ['sé'] })],
        dict: [
          { headword: 'sé', pos: 'verb', glosses: ['I know'], formOf: 'saber' },
          { headword: 'sé', pos: 'verb', glosses: ['be!'], formOf: 'ser' },
        ],
      },
    });
    const readings = await readingsOf(repo)?.('es', 'sé');
    expect(readings?.filter((entry) => !entry.formOf).map((entry) => entry.headword)).toEqual(['saber', 'ser']);
  });
});

describe('makeLexEntry', () => {
  it('builds entries that satisfy the lexicon schema', () => {
    const entry = makeLexEntry('zh', '苹果', 'noun', 1500, 'apple', { rom: 'píng guǒ', emoji: '🍎' });
    expect(entry.id).toBe('lex:zh:苹果|noun');
    expect(entry.b).toBeGreaterThan(2);
    expect(zLexEntry.safeParse(entry).success).toBe(true);
    expect(zLexEntry.safeParse(makeLexEntry('es', 'ser', 'verb', 3, ['to be', 'to exist'], { forms: ['es'] })).success).toBe(true);
  });
});

describe('createMemoryContentRepo: English search beyond the lexicon', () => {
  const swan: DictEntry = { headword: 'cisne', pos: 'noun', glosses: ['swan'], gender: 'm', rank: 9000 };
  const repo = createMemoryContentRepo({
    es: {
      lexicon: [
        makeLexEntry('es', 'pájaro', 'noun', 1300, 'bird'),
        makeLexEntry('es', 'ser', 'verb', 3, 'to be', { forms: ['sé'] }),
        makeLexEntry('es', 'saber', 'verb', 28, 'to know', { forms: ['saben', 'sabe', 'sé'] }),
      ],
      english: {
        swan: [swan],
        bird: [
          { headword: 'pájaro', pos: 'noun', glosses: ['bird'], rank: 1300 },
          { headword: 'ave', pos: 'noun', glosses: ['bird'], rank: 5200 },
        ],
      },
      readings: { sé: ['lex:es:saber|verb', 'lex:es:ser|verb'] },
    },
  });
  const words = async (q: string, limit?: number) => (await repo.search('es', q, limit)).map((e) => e.headword);

  it('finds a word only the reverse index has, with or without "to" / "a"', async () => {
    expect(await words('swan')).toEqual(['cisne']);
    expect(await words('a Swan')).toEqual(['cisne']);
    expect(await words('swans and geese')).toEqual([]);
  });

  it('lists lexicon matches first, then index matches, without repeats and within the limit', async () => {
    expect(await words('bird')).toEqual(['pájaro', 'ave']);
    expect(await words('bird', 1)).toEqual(['pájaro']);
  });

  it("orders the readings of a form by the pack's own order", async () => {
    expect((await repo.lookup('es', 'sé')).map((e) => e.headword)).toEqual(['saber', 'ser']);
  });
});
