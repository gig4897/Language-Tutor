import { describe, expect, it } from 'vitest';
import { pinyin } from 'pinyin-pro';
import { toSimplified, variantPairs } from './zhVariants';

describe('Traditional → Simplified table', () => {
  it('converts running text and leaves everything else alone', () => {
    expect(toSimplified('謝謝，沒關係！')).toBe('谢谢，没关系！');
    expect(toSimplified('我們開車去學校')).toBe('我们开车去学校');
    expect(toSimplified('你好 hello 123')).toBe('你好 hello 123');
    expect(toSimplified('')).toBe('');
  });

  it('merges the Traditional characters that share one Simplified form', () => {
    expect(toSimplified('乾幹')).toBe('干干');
    expect(toSimplified('髮發')).toBe('发发');
    expect(toSimplified('裡裏')).toBe('里里');
  });

  it('holds only real pairs: two different characters that are read the same way', () => {
    const pairs = variantPairs();
    expect(pairs.length).toBeGreaterThan(800);
    const options = { type: 'array', toneType: 'num', multiple: true } as const;
    const syllables = (char: string) =>
      pinyin(char, options).map((reading) => reading.replace(/\d$/, ''));
    const suspicious: string[] = [];
    for (const [traditional, simplified] of pairs) {
      const from = syllables(traditional);
      const to = syllables(simplified);
      const known = from[0] !== traditional && to[0] !== simplified;
      const sameSound = from.some((syllable) => to.includes(syllable));
      if (traditional === simplified || !known || !sameSound)
        suspicious.push(`${traditional}${simplified}`);
    }
    // A slip in the table (a shifted or mistyped character) would pair unrelated sounds.
    expect(suspicious).toEqual([]);
  });

  it('never maps a Simplified character onwards (the fold is stable)', () => {
    for (const [, simplified] of variantPairs()) expect(toSimplified(simplified)).toBe(simplified);
  });
});
