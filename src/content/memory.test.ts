import { describe, expect, it } from 'vitest';
import { zLexEntry } from '@/contracts/content';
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

describe('makeLexEntry', () => {
  it('builds entries that satisfy the lexicon schema', () => {
    const entry = makeLexEntry('zh', '苹果', 'noun', 1500, 'apple', { rom: 'píng guǒ', emoji: '🍎' });
    expect(entry.id).toBe('lex:zh:苹果|noun');
    expect(entry.b).toBeGreaterThan(2);
    expect(zLexEntry.safeParse(entry).success).toBe(true);
    expect(zLexEntry.safeParse(makeLexEntry('es', 'ser', 'verb', 3, ['to be', 'to exist'], { forms: ['es'] })).success).toBe(true);
  });
});
