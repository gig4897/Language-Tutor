import { describe, expect, it } from 'vitest';
import type { DictEntry, ItemState } from '@/contracts';
import { makeLexEntry } from '@/content';
import {
  frequencyPhrase,
  groupTags,
  isNotForUse,
  itemIdOfDict,
  learningForm,
  parseLexId,
  regionLabel,
  snapshotOf,
  snapshotOfText,
  viewFromDict,
  viewFromItem,
  viewFromLex,
  viewFromSlang,
} from './model';
import { FR_LEXICON, FR_SLANG } from './testkit';

const lexicon = new Map(FR_LEXICON.map((entry) => [entry.id, entry]));

describe('word model', () => {
  it('says how common a word is in a plain phrase, never a bare rank', () => {
    expect(frequencyPhrase(1, 'core')).toBe('among the 100 most common words');
    expect(frequencyPhrase(430, 'core')).toBe('among the 500 most common words');
    expect(frequencyPhrase(1703, 'core')).toBe('among the 2,000 most common words');
    expect(frequencyPhrase(5000, 'core')).toBe('among the 5,000 most common words');
    expect(frequencyPhrase(14481, 'wider')).toBe('outside the 5,000 most common words');
    expect(frequencyPhrase(undefined, 'wider')).toBe('a less common word');
    expect(frequencyPhrase(undefined, 'slang')).toBeNull();
  });

  it('gives a noun in the form it should be learned in', () => {
    expect(learningForm('fr', { headword: 'pomme', pos: 'noun', gender: 'f' })).toBe('la pomme');
    expect(learningForm('fr', { headword: 'pain', pos: 'noun', gender: 'm' })).toBe('le pain');
    expect(learningForm('fr', { headword: 'eau', pos: 'noun', gender: 'f' })).toBe("l'eau");
    expect(learningForm('es', { headword: 'mesa', pos: 'noun', gender: 'f' })).toBe('la mesa');
    expect(learningForm('pt', { headword: 'livro', pos: 'noun', gender: 'm' })).toBe('o livro');
    expect(learningForm('zh', { headword: '苹果', pos: 'noun', classifier: '个' })).toBe('一个苹果');
    expect(learningForm('fr', { headword: 'manger', pos: 'verb' })).toBeNull();
    expect(learningForm('ar', { headword: 'كتاب', pos: 'noun', gender: 'm' })).toBeNull();
  });

  it('sorts pack tags into register, variety and the rest', () => {
    expect(groupTags(['msa', 'formal', 'cognate'])).toEqual({ registers: ['formal'], varieties: ['msa'], other: ['looks like the English word'] });
    expect(groupTags([])).toEqual({ registers: [], varieties: [], other: [] });
  });

  it('tracks an inflected form under its lemma', () => {
    const stub: DictEntry = { headword: 'mangeons', pos: 'verb', glosses: ['to eat'], formOf: 'manger' };
    expect(itemIdOfDict('fr', stub)).toBe('lex:fr:manger|verb');
    const view = viewFromDict('fr', stub, lexicon);
    expect(view).toMatchObject({ itemId: 'lex:fr:manger|verb', origin: 'core', headword: 'manger', askedForm: 'mangeons' });
    expect(parseLexId(view.itemId)).toEqual({ lang: 'fr', lemma: 'manger', pos: 'verb' });
  });

  it('stores a snapshot only for words the core pack does not have', () => {
    expect(snapshotOf(viewFromLex(FR_LEXICON[2]!))).toBeUndefined();
    const wider = viewFromDict('fr', { headword: 'boulangerie', pos: 'noun', glosses: ['bakery', 'bakehouse', 'baking'], rank: 6200 }, lexicon);
    expect(wider.origin).toBe('wider');
    expect(snapshotOf(wider)).toEqual({ text: 'boulangerie', en: 'bakery; bakehouse', pos: 'noun', rank: 6200 });
    expect(snapshotOf(viewFromSlang(FR_SLANG[0]!))).toMatchObject({ text: 'meuf', en: 'woman, girl; girlfriend', note: FR_SLANG[0]!.usage });
    expect(snapshotOfText({ text: 'pomme', en: 'apple' }, FR_LEXICON[2]!)).toEqual({ text: 'pomme', en: 'apple', pos: 'noun', rank: 1703 });
  });

  it('marks vulgar words and rude slang as not for use', () => {
    expect(isNotForUse(viewFromLex(FR_LEXICON.find((entry) => entry.lemma === 'merde')!))).toBe(true);
    expect(isNotForUse(viewFromLex(FR_LEXICON[2]!))).toBe(false);
    expect(isNotForUse(viewFromSlang(FR_SLANG[0]!))).toBe(false); // cheeky
    expect(isNotForUse(viewFromSlang(FR_SLANG[2]!))).toBe(true); // rude in polite company
  });

  it('shows a captured word from its snapshot when the pack does not have it', () => {
    const item = { itemId: 'lex:fr:croissant|noun', b: 4, snapshot: { text: 'croissant', en: 'croissant' } } as ItemState;
    expect(viewFromItem(item, lexicon)).toMatchObject({ origin: 'snapshot', headword: 'croissant', glosses: ['croissant'], pos: 'noun' });
    const core = { itemId: 'lex:fr:pomme|noun', b: 2 } as ItemState;
    expect(viewFromItem(core, lexicon)?.origin).toBe('core');
    expect(viewFromItem({ itemId: 'gram:fr:articles', b: 1 } as ItemState, lexicon)).toBeNull();
  });

  it('names regions in English', () => {
    expect(regionLabel('FR')).toBe('France');
    expect(regionLabel('online')).toBe('online');
  });

  it('keeps fixture ids in the contract shape', () => {
    expect(makeLexEntry('fr', 'eau', 'noun', 300, 'water').id).toBe('lex:fr:eau|noun');
  });
});
