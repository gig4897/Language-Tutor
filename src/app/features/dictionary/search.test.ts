import { describe, expect, it } from 'vitest';
import type { LearnerState } from '@/contracts';
import { createMemoryContentRepo } from '@/content';
import { FR_LEXICON, FR_SLANG, FR_WIDER } from '../words/testkit';
import { buildHits, foldTerm, matchSlang, resolveWord } from './search';

const lexicon = new Map(FR_LEXICON.map((entry) => [entry.id, entry]));
const content = createMemoryContentRepo({ fr: { lexicon: FR_LEXICON, dict: FR_WIDER, slang: FR_SLANG } });

describe('dictionary search helpers', () => {
  it('folds case and accents when matching a typed term', () => {
    expect(foldTerm('fr', 'Élève')).toBe('eleve');
    expect(foldTerm('fr', '  Avoir   le  SEUM ')).toBe('avoir le seum');
  });

  it('finds slang by its term, a word of a phrase, or a word of its meaning', () => {
    expect(matchSlang('fr', FR_SLANG, 'meuf').exact.map((entry) => entry.id)).toEqual(['slang:fr:meuf']);
    expect(matchSlang('fr', FR_SLANG, 'seum').loose.map((entry) => entry.id)).toEqual(['slang:fr:avoir-le-seum']);
    expect(matchSlang('fr', FR_SLANG, 'girlfriend').loose.map((entry) => entry.id)).toEqual(['slang:fr:meuf']);
    expect(matchSlang('fr', FR_SLANG, 'me')).toEqual({ exact: [], loose: [FR_SLANG[0]] });
    expect(matchSlang('fr', FR_SLANG, '')).toEqual({ exact: [], loose: [] });
  });

  it('keeps the order the content repo ranked the results in', async () => {
    const entries = await content.search('fr', 'pom');
    const hits = buildHits('fr', entries, lexicon, FR_SLANG, 'pom');
    expect(hits.map((hit) => hit.headword)).toEqual(entries.map((entry) => entry.headword));
    expect(hits.map((hit) => hit.headword)).toEqual(['pomme', 'pompier', 'pompe']); // most frequent first
  });

  it('attaches the vetted slang note to the matching word, and adds slang phrases the lexicon lacks', async () => {
    const meuf = buildHits('fr', await content.search('fr', 'meuf'), lexicon, FR_SLANG, 'meuf');
    expect(meuf).toHaveLength(1);
    expect(meuf[0]).toMatchObject({ itemId: 'lex:fr:meuf|noun', origin: 'core' });
    expect(meuf[0]?.slang?.id).toBe('slang:fr:meuf');

    const charo = buildHits('fr', await content.search('fr', 'charo'), lexicon, FR_SLANG, 'charo');
    expect(charo.map((hit) => [hit.itemId, hit.origin])).toEqual([['slang:fr:charo', 'slang']]);
  });

  it('shows a word once when it is reached both directly and through one of its forms', async () => {
    const hits = buildHits('fr', await content.search('fr', 'sauce'), lexicon, [], 'sauce');
    expect(hits.map((hit) => hit.itemId)).toEqual(['lex:fr:saucer|verb']);
    expect(hits[0]).toMatchObject({ headword: 'saucer', origin: 'wider', askedForm: 'sauce' });
  });

  it('resolves an item id from the lexicon, the wider dictionary, the slang pack or a stored snapshot', async () => {
    const base = { content, lang: 'fr' as const, lexicon, slang: FR_SLANG, state: null };
    expect(await resolveWord({ ...base, itemId: 'lex:fr:pomme|noun' })).toMatchObject({ origin: 'core', headword: 'pomme' });
    expect(await resolveWord({ ...base, itemId: 'lex:fr:boulangerie|noun' })).toMatchObject({ origin: 'wider', headword: 'boulangerie', glosses: ['bakery'] });
    expect(await resolveWord({ ...base, itemId: 'slang:fr:charo' })).toMatchObject({ origin: 'slang', headword: 'charo' });
    expect((await resolveWord({ ...base, itemId: 'lex:fr:meuf|noun' }))?.slang?.id).toBe('slang:fr:meuf');
    expect(await resolveWord({ ...base, itemId: 'lex:fr:zzz|noun' })).toBeNull();
    expect(await resolveWord({ ...base, itemId: 'lex:es:mesa|noun' })).toBeNull(); // another language's word

    const state = { items: new Map([['lex:fr:kouign-amann|noun', { itemId: 'lex:fr:kouign-amann|noun', b: 5, snapshot: { text: 'kouign-amann', en: 'a Breton cake' } }]]) } as unknown as LearnerState;
    expect(await resolveWord({ ...base, state, itemId: 'lex:fr:kouign-amann|noun' })).toMatchObject({ origin: 'snapshot', headword: 'kouign-amann', glosses: ['a Breton cake'] });
  });
});
