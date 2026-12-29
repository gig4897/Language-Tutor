import { describe, expect, it } from 'vitest';
import { getLexIndex, makeLexEntry } from '@/content';
import { segmentHan } from './zh';

const index = getLexIndex(
  'zh',
  [
    ['我', 2],
    ['的', 1],
    ['不', 5],
    ['好', 20],
    ['意思', 600],
    ['不好意思', 2600],
    ['研究', 500],
    ['研究生', 3000],
    ['生命', 800],
    ['命', 1600],
    ['火车', 1800],
    ['站', 900],
    ['在', 10],
    ['小', 60],
    ['电', 750],
    ['脑', 2200],
    ['中国', 100],
    ['人', 30],
    ['从', 90],
    ['小学', 2000],
    ['学习', 300],
    ['习', 4000],
    ['马', 1500],
    ['大', 50],
  ].map(([lemma, rank]) => makeLexEntry('zh', lemma as string, 'noun', rank as number, 'x')),
);

/** Segment `text` given ICU-style boundaries marked with "|". */
function seg(marked: string, dictWords: string[] = []): string[] {
  const chars: string[] = [];
  const cuts = new Set<number>();
  for (const ch of Array.from(marked)) {
    if (ch === '|') cuts.add(chars.length);
    else chars.push(ch);
  }
  return segmentHan(chars, cuts, index, new Set(dictWords)).map(
    (p) =>
      `${chars.slice(p.start, p.end).join('')}${p.kind === 'lexicon' ? '' : p.kind === 'dictionary' ? '*' : '?'}`,
  );
}

describe('segmentHan', () => {
  it('lets multi-character lexicon words win over their parts', () => {
    expect(seg('不好|意思')).toEqual(['不好意思']);
    expect(seg('不|好|意|思')).toEqual(['不好意思']);
  });

  it('splits a segment the lexicon does not know into known words', () => {
    expect(seg('我的')).toEqual(['我', '的']);
    expect(seg('火车站')).toEqual(['火车', '站']);
  });

  it('breaks ties with the proposed boundaries, then frequency', () => {
    expect(seg('研究|生命')).toEqual(['研究', '生命']);
    expect(seg('研究生|命')).toEqual(['研究生', '命']);
    expect(seg('从小|学习')).toEqual(['从', '小', '学习']);
    expect(seg('从|小学|习')).toEqual(['从', '小学', '习']);
  });

  it('repairs a bad boundary when the lexicon has a better reading', () => {
    expect(seg('火车|站在')).toEqual(['火车', '站', '在']);
  });

  it('keeps unknown segments whole when they cannot be covered', () => {
    expect(seg('奥巴马')).toEqual(['奥巴马?']);
    expect(seg('小明')).toEqual(['小明?']);
    expect(seg('王小明')).toEqual(['王小明?']);
    expect(seg('澳大利亚')).toEqual(['澳大利亚?']); // 大 is known, the rest is not
    expect(seg('我|爱|你')).toEqual(['我', '爱?', '你?']);
  });

  it('does not let a dictionary phrase swallow two very common words', () => {
    expect(seg('我的', ['我的'])).toEqual(['我', '的']);
    expect(seg('不好', ['不好'])).toEqual(['不', '好']);
    expect(seg('小马', ['小马'])).toEqual(['小马*']); // 马 is not that common: trust the dictionary
  });

  it('keeps a two-character dictionary word whole, and splits longer ones that split cleanly', () => {
    expect(seg('电脑')).toEqual(['电', '脑']);
    expect(seg('电脑', ['电脑'])).toEqual(['电脑*']);
    expect(seg('火车站', ['火车站'])).toEqual(['火车', '站']);
    expect(seg('中国人', ['中国人'])).toEqual(['中国', '人']);
    expect(seg('巧克力', ['巧克力'])).toEqual(['巧克力*']);
    expect(seg('马马虎虎', ['马马虎虎'])).toEqual(['马马虎虎*']);
  });

  it('works without any proposed boundaries and on empty or long input', () => {
    expect(seg('我的研究生命')).toEqual(['我', '的', '研究', '生命']);
    expect(seg('')).toEqual([]);
    const long = '我的火车站在中国人的小学'.repeat(40);
    const started = performance.now();
    expect(seg(long).join('').replace(/[?*]/g, '')).toBe(long);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
