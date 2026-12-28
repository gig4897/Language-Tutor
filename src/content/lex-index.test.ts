import { describe, expect, it } from 'vitest';
import type { LexEntry } from '@/contracts/content';
import { getLexIndex, LexIndex, lexToDict } from './lex-index';
import { makeLexEntry } from './memory';

const es: LexEntry[] = [
  makeLexEntry('es', 'de', 'prep', 1, ['of', 'from']),
  makeLexEntry('es', 'ser', 'verb', 8, 'to be', { forms: ['soy', 'es', 'era', 'fue'] }),
  makeLexEntry('es', 'como', 'conj', 20, ['like', 'as']),
  makeLexEntry('es', 'ir', 'verb', 30, 'to go', { forms: ['voy', 'va', 'fue'] }),
  makeLexEntry('es', 'venir', 'verb', 60, 'to come', { forms: ['vengo', 'viene', 'vino', 'venimos'] }),
  makeLexEntry('es', 'casa', 'noun', 100, ['house', 'home']),
  makeLexEntry('es', 'llegar', 'verb', 150, ['to arrive', 'to come']),
  makeLexEntry('es', 'comer', 'verb', 300, 'to eat', { forms: ['como', 'come', 'comemos', 'comió'] }),
  makeLexEntry('es', 'comenzar', 'verb', 500, ['to begin, to start']),
  makeLexEntry('es', 'comida', 'noun', 600, ['food', 'meal']),
  makeLexEntry('es', 'cómo', 'adv', 70, 'how'),
  makeLexEntry('es', 'vino', 'noun', 900, 'wine'),
  makeLexEntry('es', 'canción', 'noun', 1200, 'song', { forms: ['canciones'] }),
  makeLexEntry('es', 'almorzar', 'verb', 2500, 'to eat lunch'),
  makeLexEntry('es', 'año', 'noun', 90, 'year'),
  makeLexEntry('es', 'gracias', 'intj', 40, 'thank you'),
  makeLexEntry('es', 'comedor', 'noun', 3000, 'dining room'),
  makeLexEntry('es', 'beber', 'verb', 700, ['to drink (a beverage)']),
];

const zh: LexEntry[] = [
  makeLexEntry('zh', '吗', 'part', 30, '(question particle)', { rom: 'ma' }),
  makeLexEntry('zh', '妈', 'noun', 400, 'mum', { rom: 'mā' }),
  makeLexEntry('zh', '马', 'noun', 900, 'horse', { rom: 'mǎ' }),
  makeLexEntry('zh', '骂', 'verb', 2000, 'to scold', { rom: 'mà' }),
  makeLexEntry('zh', '妈妈', 'noun', 300, 'mum', { rom: 'mā ma' }),
  makeLexEntry('zh', '马上', 'adv', 500, 'at once', { rom: 'mǎ shàng' }),
  makeLexEntry('zh', '你', 'pron', 3, 'you', { rom: 'nǐ' }),
  makeLexEntry('zh', '你好', 'intj', 350, 'hello', { rom: 'nǐ hǎo' }),
  makeLexEntry('zh', '你们', 'pron', 200, 'you (plural)', { rom: 'nǐ men' }),
  makeLexEntry('zh', '女儿', 'noun', 1500, 'daughter', { rom: 'nǚ ér' }),
  makeLexEntry('zh', '吃', 'verb', 150, 'to eat', { rom: 'chī' }),
  makeLexEntry('zh', '他', 'pron', 8, 'he', { rom: 'tā' }),
];

const hi: LexEntry[] = [
  makeLexEntry('hi', 'लड़का', 'noun', 240, 'boy', { rom: 'laṛkā' }),
  makeLexEntry('hi', 'नाम', 'noun', 120, 'name', { rom: 'nām' }),
  makeLexEntry('hi', 'पानी', 'noun', 200, 'water', { rom: 'pānī' }),
  makeLexEntry('hi', 'खाना', 'verb', 150, 'to eat', { rom: 'khānā', forms: ['खाता', 'खाया'] }),
  makeLexEntry('hi', 'ज़रूरत', 'noun', 350, 'need', { rom: 'zarūrat' }),
  makeLexEntry('hi', 'नमस्ते', 'intj', 800, 'hello', { rom: 'namaste' }),
];

const ar: LexEntry[] = [
  makeLexEntry('ar', 'كِتَاب', 'noun', 300, 'book', { rom: 'kitāb', forms: ['كتب'] }),
  makeLexEntry('ar', 'كَتَبَ', 'verb', 350, 'to write', { rom: 'kataba' }),
  makeLexEntry('ar', 'بَيْت', 'noun', 200, 'house', { rom: 'bayt' }),
];

const lemmas = (index: LexIndex, query: string, limit = 10) => index.search(query, limit).entries.map((e) => e.lemma);

describe('LexIndex: forms', () => {
  const index = new LexIndex('es', es);

  it('maps headwords and forms to entries, best first', () => {
    expect(index.hits('casa').map((h) => [h.entry.lemma, h.exact])).toEqual([['casa', true]]);
    expect(index.hits('como').map((h) => [h.entry.lemma, h.exact])).toEqual([['como', true], ['comer', false]]);
    expect(index.hits('fue').map((h) => h.entry.lemma)).toEqual(['ser', 'ir']);
    // A frequent verb's form beats a rare noun spelled the same way.
    expect(index.hits('vino').map((h) => h.entry.lemma)).toEqual(['venir', 'vino']);
    expect(index.hits('nada')).toEqual([]);
  });

  it('trusts a headword over a rarely used form of a more frequent word', () => {
    const arabic = new LexIndex('ar', [
      makeLexEntry('ar', 'سَاق', 'noun', 1160, 'leg', { rom: 'sāq', forms: ['سيقان', 'سوق'] }),
      makeLexEntry('ar', 'سُوق', 'noun', 1506, 'market', { rom: 'sūq', forms: ['أسواق'] }),
    ]);
    expect(arabic.hits('سوق').map((h) => h.entry.rom)).toEqual(['sūq', 'sāq']);
    // …while the first form of a much more frequent word still wins.
    const spanish = new LexIndex('es', [
      makeLexEntry('es', 'ser', 'verb', 3, 'to be', { forms: ['es', 'era'] }),
      makeLexEntry('es', 'era', 'noun', 1608, 'era'),
    ]);
    expect(spanish.hits('era').map((h) => h.entry.pos)).toEqual(['verb', 'noun']);
  });

  it('knows which keys exist, how frequent they are and how long they get', () => {
    expect(index.has('comió')).toBe(true);
    expect(index.has('comio')).toBe(false);
    expect(index.rankOf('casa')).toBe(100);
    expect(index.rankOf('como')).toBe(20);
    expect(index.rankOf('comió')).toBe(300 * 5); // the fourth form listed: rank × (4 + 1)
    expect(index.rankOf('zzz')).toBeUndefined();
    expect(index.maxKeyLength).toBe('canciones'.length);
    expect(index.byId.get('lex:es:comer|verb')?.lemma).toBe('comer');
  });

  it('restores missing accents on a second pass, but never removes written ones', () => {
    expect(index.resolve('cancion').map((h) => h.entry.lemma)).toEqual(['canción']);
    expect(index.resolve('ano').map((h) => h.entry.lemma)).toEqual(['año']);
    expect(index.resolve('Canción').map((h) => h.entry.lemma)).toEqual(['canción']);
    expect(index.resolve('cásá')).toEqual([]);
    expect(index.resolve('')).toEqual([]);
  });

  it('matches nukta and nasal variants loosely for Hindi, alif forms for Arabic', () => {
    const hindi = new LexIndex('hi', hi);
    expect(hindi.resolve('जरूरत').map((h) => h.entry.lemma)).toEqual(['ज़रूरत']);
    expect(hindi.resolve('लडका').map((h) => h.entry.lemma)).toEqual(['लड़का']);
    const arabic = new LexIndex('ar', ar);
    expect(arabic.hits('كتب').map((h) => h.entry.lemma)).toEqual(['كَتَبَ', 'كِتَاب']);
    expect(arabic.resolve('كِتابٌ').map((h) => h.entry.lemma)).toEqual(['كِتَاب']);
  });

  it('is built once per lexicon array', () => {
    expect(getLexIndex('es', es)).toBe(getLexIndex('es', es));
    expect(getLexIndex('es', es.slice())).not.toBe(getLexIndex('es', es));
  });

  it('tolerates empty and odd lexicons', () => {
    expect(new LexIndex('es', []).search('casa', 5)).toEqual({ entries: [], strong: false });
    const odd = new LexIndex('es', [makeLexEntry('es', 'a b', 'phrase', 5, 'x', { forms: ['', 'a b', 'a b'] })]);
    expect(odd.hits('a b')).toHaveLength(1);
    expect(odd.size).toBe(1);
  });
});

describe('LexIndex: search in the target language', () => {
  const index = new LexIndex('es', es);

  it('ranks exact headword, then exact form, then prefixes by frequency', () => {
    // como (headword) · cómo (same letters, accent aside) · comer (through its form "como")
    expect(lemmas(index, 'como')).toEqual(['como', 'cómo', 'comer']);
    // …then headword prefixes by frequency, and last the English glosses that start with it ("come")
    expect(lemmas(index, 'com')).toEqual(['como', 'cómo', 'comer', 'comenzar', 'comida', 'comedor', 'venir', 'llegar']);
    expect(lemmas(index, 'comi')).toEqual(['comida', 'comer']); // comer through "comió"
  });

  it('is accent- and case-insensitive on prefixes', () => {
    expect(lemmas(index, 'CANCION')).toEqual(['canción']);
    expect(lemmas(index, 'canc')).toEqual(['canción']);
    expect(lemmas(index, 'ano')).toEqual(['año']);
  });

  it('finds a lemma by an inflected form', () => {
    expect(lemmas(index, 'vengo')).toEqual(['venir']);
    expect(lemmas(index, 'veni')).toEqual(['venir']);
    expect(lemmas(index, 'canciones')).toEqual(['canción']);
  });

  it('reports whether anything matched exactly', () => {
    expect(index.search('como', 5).strong).toBe(true);
    expect(index.search('comer', 5).strong).toBe(true);
    expect(index.search('comen', 5).strong).toBe(false);
    expect(index.search('zzz', 5)).toEqual({ entries: [], strong: false });
  });

  it('honours the limit', () => {
    expect(lemmas(index, 'c', 3)).toHaveLength(3);
    expect(lemmas(index, 'c', 0)).toEqual([]);
  });
});

describe('LexIndex: search by English gloss', () => {
  const index = new LexIndex('es', es);

  it('ranks a whole-gloss match above a word inside a longer gloss, then by frequency', () => {
    expect(lemmas(index, 'eat')).toEqual(['comer', 'almorzar']);
    expect(lemmas(index, 'to eat')).toEqual(['comer', 'almorzar']);
    // venir (main sense "to come") · comer (its form "come") · llegar (a secondary sense) · prefixes
    expect(lemmas(index, 'come')).toEqual(['venir', 'comer', 'llegar', 'comenzar', 'comedor']);
  });

  it("puts a word's main sense before another word's secondary one, whatever their frequency", () => {
    const index2 = new LexIndex('fr', [
      makeLexEntry('fr', 'prendre', 'verb', 40, ['to take', 'to eat, to drink']),
      makeLexEntry('fr', 'manger', 'verb', 300, 'to eat'),
      makeLexEntry('fr', 'déjeuner', 'verb', 900, 'to eat lunch'),
    ]);
    expect(lemmas(index2, 'eat')).toEqual(['manger', 'prendre', 'déjeuner']);
    expect(lemmas(index2, 'drink')).toEqual(['prendre']);
  });

  it('matches each sense of a comma-separated gloss, and ignores bracketed notes', () => {
    expect(lemmas(index, 'start')).toEqual(['comenzar']);
    expect(lemmas(index, 'drink')).toEqual(['beber']);
  });

  it('handles multi-word and stop-word queries', () => {
    expect(lemmas(index, 'thank you')).toEqual(['gracias']);
    expect(lemmas(index, 'dining room')).toEqual(['comedor']);
    expect(lemmas(index, 'of')).toEqual(['de']);
    expect(lemmas(index, 'be')).toEqual(['ser', 'beber']);
  });

  it('matches gloss-word prefixes last', () => {
    expect(lemmas(index, 'hou')).toEqual(['casa']);
    expect(lemmas(index, 'foo')).toEqual(['comida']);
  });
});

describe('LexIndex: search by romanisation', () => {
  it('zh: pinyin without tones matches every tone, most frequent first', () => {
    const index = new LexIndex('zh', zh);
    expect(lemmas(index, 'ma')).toEqual(['吗', '妈', '马', '骂', '妈妈', '马上']);
    expect(lemmas(index, 'nihao')).toEqual(['你好']);
    expect(lemmas(index, 'ni hao')).toEqual(['你好']);
  });

  it('zh: tone marks or numbers put the matching tone first', () => {
    const index = new LexIndex('zh', zh);
    expect(lemmas(index, 'ma3')[0]).toBe('马');
    expect(lemmas(index, 'mǎ')[0]).toBe('马');
    expect(lemmas(index, 'ma4')[0]).toBe('骂');
    expect(lemmas(index, 'ni3hao3')).toEqual(['你好']);
    expect(lemmas(index, 'nv3er2')).toEqual(['女儿']);
    expect(lemmas(index, 'nü')).toEqual(['女儿']);
  });

  it('zh: characters match headwords by prefix; English matches glosses', () => {
    const index = new LexIndex('zh', zh);
    expect(lemmas(index, '你')).toEqual(['你', '你们', '你好']);
    expect(lemmas(index, '妈')).toEqual(['妈', '妈妈']);
    expect(lemmas(index, 'eat')).toEqual(['吃']);
    expect(lemmas(index, 'he')).toEqual(['他']); // two letters are too few to match "hello" by prefix
    expect(lemmas(index, 'hel')).toEqual(['你好']);
  });

  it('hi: romanisation is matched loosely', () => {
    const index = new LexIndex('hi', hi);
    expect(lemmas(index, 'ladka')).toEqual(['लड़का']); // ṛ is usually typed d
    expect(lemmas(index, 'larka')).toEqual(['लड़का']);
    expect(lemmas(index, 'laṛkā')).toEqual(['लड़का']);
    expect(lemmas(index, 'naam')).toEqual(['नाम', 'नमस्ते']); // exact, then prefix
    expect(lemmas(index, 'paani')).toEqual(['पानी']);
    expect(lemmas(index, 'kha')).toEqual(['खाना']);
    expect(lemmas(index, 'पा')).toEqual(['पानी']);
    expect(lemmas(index, 'खाया')).toEqual(['खाना']);
    expect(lemmas(index, 'water')).toEqual(['पानी']);
  });

  it('ar: unvowelled queries match vowelled headwords and forms', () => {
    const index = new LexIndex('ar', ar);
    expect(lemmas(index, 'كتاب')).toEqual(['كِتَاب']);
    expect(lemmas(index, 'كتب')).toEqual(['كَتَبَ', 'كِتَاب']);
    expect(lemmas(index, 'kitab')).toEqual(['كِتَاب']);
    expect(lemmas(index, 'house')).toEqual(['بَيْت']);
  });
});

describe('lexToDict', () => {
  it('carries the fields the dictionary screen shows, and copies arrays', () => {
    const entry = makeLexEntry('es', 'casa', 'noun', 100, ['house'], { gender: 'f', ipa: '/ˈkasa/', tags: ['cognate'], emoji: '🏠' });
    const dict = lexToDict(entry);
    expect(dict).toEqual({ headword: 'casa', pos: 'noun', glosses: ['house'], rank: 100, gender: 'f', ipa: '/ˈkasa/', tags: ['cognate'] });
    dict.glosses.push('x');
    expect(entry.glosses).toEqual(['house']);
  });
});
