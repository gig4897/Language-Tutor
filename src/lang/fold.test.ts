import { describe, expect, it } from 'vitest';
import {
  asciiDigits,
  editDistance,
  looksLikePinyin,
  looseKey,
  pinyinKey,
  romanKey,
  stripLatinDiacritics,
} from './fold';

describe('pinyinKey', () => {
  it('reduces tone marks, tone numbers and plain letters to one shape', () => {
    expect(pinyinKey('nǐ hǎo')).toEqual({ letters: 'nihao', tones: '33', toned: true });
    expect(pinyinKey('ni3hao3')).toEqual({ letters: 'nihao', tones: '33', toned: true });
    expect(pinyinKey('Ni3 Hao3')).toEqual({ letters: 'nihao', tones: '33', toned: true });
    expect(pinyinKey('nihao')).toEqual({ letters: 'nihao', tones: '', toned: false });
  });

  it('treats ü, v and u: alike, and ignores apostrophes and spaces', () => {
    expect(pinyinKey('nǚ ér').letters).toBe('nver');
    expect(pinyinKey('nv3er2')).toEqual(pinyinKey("nǚ'ér"));
    expect(pinyinKey('lu:4').letters).toBe('lv');
    expect(pinyinKey('lüè')).toEqual({ letters: 'lve', tones: '4', toned: true });
    expect(pinyinKey("Xī'ān")).toEqual(pinyinKey('xi1 an1'));
    expect(pinyinKey('jv2').letters).toBe('ju');
  });

  it('leaves neutral tones out, however they are written', () => {
    expect(pinyinKey('xǐ huan').tones).toBe('3');
    expect(pinyinKey('xi3huan5').tones).toBe('3');
    expect(pinyinKey('xi3 huan0').tones).toBe('3');
    expect(pinyinKey('ma5')).toEqual({ letters: 'ma', tones: '', toned: true });
  });

  it('recognises what could be typed pinyin', () => {
    expect(looksLikePinyin('ni3 hao3')).toBe(true);
    expect(looksLikePinyin('nǐ hǎo')).toBe(true);
    expect(looksLikePinyin('你好')).toBe(false);
    expect(looksLikePinyin('123')).toBe(false);
    expect(looksLikePinyin('ni9')).toBe(false);
  });
});

describe('editDistance', () => {
  it('counts insertions, deletions, substitutions and transpositions', () => {
    expect(editDistance('cancion', 'cancion', 2)).toBe(0);
    expect(editDistance('cancion', 'cancon', 2)).toBe(1);
    expect(editDistance('cancion', 'canciion', 2)).toBe(1);
    expect(editDistance('cancion', 'cansion', 2)).toBe(1);
    expect(editDistance('cancion', 'cancoin', 2)).toBe(1);
    expect(editDistance('cancion', 'cnacoin', 2)).toBe(2);
  });

  it('gives up early past the limit', () => {
    expect(editDistance('abcdef', 'uvwxyz', 1)).toBe(2);
    expect(editDistance('a', 'abcdef', 2)).toBe(3);
    expect(editDistance('', 'ab', 5)).toBe(2);
  });

  it('works on code points, not UTF-16 units', () => {
    expect(editDistance('a😀b', 'a😃b', 2)).toBe(1);
    expect(editDistance('किताब', 'कताब', 1)).toBe(1);
  });
});

describe('folding', () => {
  it('strips Latin diacritics only', () => {
    expect(stripLatinDiacritics('canción más Über cœur')).toBe('cancion mas Uber coeur');
    expect(stripLatinDiacritics('año', true)).toBe('año');
    expect(stripLatinDiacritics('año')).toBe('ano');
    expect(stripLatinDiacritics('किताब كِتَاب')).toBe('किताब كِتَاب');
  });

  it('maps every digit system to ASCII', () => {
    expect(asciiDigits('٣ ३ ৩ ３ 3')).toBe('3 3 3 3 3');
  });

  it('builds loose keys per language', () => {
    expect(looseKey('es', 'Canción')).toBe('cancion');
    expect(looseKey('fr', 'L’Été')).toBe("l'ete");
    expect(looseKey('hi', 'ज़रूरत')).toBe(looseKey('hi', 'जरूरत'));
    expect(looseKey('hi', 'हिन्दी')).toBe(looseKey('hi', 'हिंदी'));
    expect(looseKey('hi', 'हूँ')).toBe(looseKey('hi', 'हूं'));
    expect(looseKey('hi', 'गयी')).toBe(looseKey('hi', 'गई'));
    expect(looseKey('hi', 'ये')).toBe('ये');
    expect(looseKey('bn', 'বাড়ি')).toBe(looseKey('bn', 'বাডি'));
    expect(looseKey('bn', 'রঙ')).toBe(looseKey('bn', 'রং'));
    expect(looseKey('ar', 'عَلَى')).toBe(looseKey('ar', 'علي'));
    expect(looseKey('zh', '你好')).toBe('你好');
  });

  it('folds typed romanisation loosely', () => {
    expect(romanKey('laṛkā')).toBe('larka');
    expect(romanKey('Naam')).toBe(romanKey('nām'));
    expect(romanKey('meetha')).toBe(romanKey('mīṭhā'));
    expect(romanKey('doodh')).toBe(romanKey('dūdh'));
    expect(romanKey('ʕarabiyy')).toBe('arabiyy');
  });
});
