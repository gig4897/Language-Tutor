import { describe, expect, it } from 'vitest';
import { collectTranslationEvidence, englishStems, stemEnglish } from './lib/evidence';
import { allocate, blendMasses, rankLemmas, type Candidate, type LemmaInfo } from './lib/lemmatize';

/** A tiny Spanish-like world. Indices: 0 ser · 1 son(noun) · 2 para(prep) · 3 parar · 4 casa · 5 casar · 6 ir · 7 saber */
const info: LemmaInfo[] = [
  { pos: 'verb', closed: false, weak: false, order: 0, page: 'ser' },
  { pos: 'noun', closed: false, weak: false, order: 1, page: 'son' },
  { pos: 'prep', closed: true, weak: false, order: 2, page: 'para' },
  { pos: 'verb', closed: false, weak: false, order: 3, page: 'parar' },
  { pos: 'noun', closed: false, weak: false, order: 4, page: 'casa' },
  { pos: 'verb', closed: false, weak: false, order: 5, page: 'casar' },
  { pos: 'verb', closed: false, weak: false, order: 6, page: 'ir' },
  { pos: 'verb', closed: false, weak: false, order: 7, page: 'saber' },
];
const head = (lemma: number, prior = 1): Candidate => ({ lemma, head: true, prior });
const form = (lemma: number, prior: number, src: Candidate['src'] = 'form'): Candidate => ({ lemma, head: false, prior, src });

const index = new Map<string, Candidate[]>([
  ['ser', [head(0, 0.12)]],
  ['es', [form(0, 0.15)]],
  ['soy', [form(0, 0.09)]],
  ['son', [head(1, 0.75), form(0, 0.06)]],
  ['para', [head(2), form(3, 0.18)]],
  ['parar', [head(3, 0.12)]],
  ['paró', [form(3, 0.075)]],
  ['casa', [head(4, 0.75), form(5, 0.18)]],
  ['casas', [form(4, 0.25), form(5, 0.09)]],
  ['casar', [head(5, 0.12)]],
  ['ir', [head(6, 0.12)]],
  ['voy', [form(6, 0.09)]],
  ['fue', [form(0, 0.075), form(6, 0.075)]],
  ['saber', [head(7, 0.12)]],
  ['sé', [form(0, 0.045), form(7, 0.09)]],
]);
const counts = new Map([
  ['ser', 1000], ['es', 20000], ['soy', 2000], ['son', 3000], ['para', 5000], ['parar', 100], ['paró', 50], ['casa', 1500],
  ['casas', 100], ['casar', 40], ['ir', 3000], ['voy', 9000], ['fue', 900], ['saber', 300], ['sé', 1000], ['zzz', 7],
]);
const lookup = (key: string) => index.get(key);
const share = (a: ReturnType<typeof allocate>, key: string) => Object.fromEntries(a.shares.get(key)!.map((p) => [p.lemma, Math.round(p.count)]));

describe('allocate', () => {
  const a = allocate(counts, lookup, info);

  it('counts unmapped tokens but does not credit them', () => {
    expect(a.totalTokens).toBe([...counts.values()].reduce((x, y) => x + y, 0));
    expect(a.coveredTokens).toBe(a.totalTokens - 7);
    expect(a.shares.has('zzz')).toBe(false);
  });

  it('lets a strong lemma take a spelling from a headword with no evidence of its own (son → ser)', () => {
    expect(share(a, 'son')).toEqual({ 0: 3000 });
  });

  it('keeps a function word against a verb that merely inflects to it (para)', () => {
    expect(share(a, 'para')).toEqual({ 2: 5000 });
  });

  it('keeps a supported noun against a weak verb (casa), and splits a shared form by lemma size', () => {
    expect(share(a, 'casa')).toEqual({ 4: 1500 });
    const casas = share(a, 'casas');
    expect(casas[4]).toBeGreaterThan(90);
    const fue = share(a, 'fue');
    expect(fue[0]).toBeGreaterThan(fue[6]!); // ser is bigger than ir
    expect(fue[0]! + fue[6]!).toBe(900);
  });

  it('ranks by summed mass and honours the filter', () => {
    const ranked = rankLemmas(a.mass, info, (i) => i !== 2);
    expect(ranked[0]).toBe(0);
    expect(ranked).not.toContain(2);
    expect(a.mass[0]).toBeGreaterThan(26000);
  });

  it('applies reviewed overrides', () => {
    const forced = allocate(counts, lookup, info, { overrides: new Map([['son', 1]]) });
    expect(share(forced, 'son')).toEqual({ 1: 3000 });
  });

  it('splits a noun/verb homograph by sentence context when given', () => {
    const hinted = allocate(counts, lookup, info, { nounShare: (key) => (key === 'casa' ? 0.8 : undefined) });
    // the verb side is capped by what casar can plausibly explain
    const casa = share(hinted, 'casa');
    expect(casa[4]).toBeGreaterThanOrEqual(1200);
    expect(casa[4]! + (casa[5] ?? 0)).toBe(1500);
  });

  it('follows a translation-evidence plan (sé: mostly saber)', () => {
    const planned = allocate(counts, lookup, info, {
      plan: (key, cands) =>
        key === 'sé' ? [{ cands: cands.filter((c) => c.lemma === 7), share: 0.9 }, { cands: cands.filter((c) => c.lemma === 0), share: 0.1 }] : undefined,
    });
    expect(share(planned, 'sé')).toEqual({ 7: 900, 0: 100 });
  });
});

describe('homograph headwords', () => {
  it('prefers the function word unless an earlier open-class entry of the same page visibly inflects', () => {
    const two: LemmaInfo[] = [
      { pos: 'noun', closed: false, weak: false, order: 0, page: 'pas' },
      { pos: 'adv', closed: true, weak: false, order: 1, page: 'pas' },
    ];
    const pas = allocate(new Map([['pas', 1000]]), () => [head(0, 0.75), head(1)], two);
    expect(pas.mass[1]).toBe(1000); // the noun "step" has no form of its own

    const katha = allocate(
      new Map([['kotha', 1000], ['kothar', 300]]),
      (k) => (k === 'kotha' ? [head(0, 0.75), head(1)] : [form(0, 0.25, 'table')]),
      two,
    );
    expect(katha.mass[0]).toBe(1300); // the noun inflects in the corpus and is listed first
  });

  it('never lets an entry with only rare senses win', () => {
    const weak: LemmaInfo[] = [
      { pos: 'adv', closed: true, weak: true, order: 0, page: 'he' },
      { pos: 'verb', closed: false, weak: false, order: 1, page: 'haber' },
    ];
    const a = allocate(new Map([['he', 500]]), () => [head(0), form(1, 0.09)], weak);
    expect(a.mass[1]).toBe(500);
  });
});

describe('blendMasses', () => {
  it('is the identity for one source and penalises a lemma missing from one of two', () => {
    const one = Float64Array.from([5, 0]);
    expect([...blendMasses([one], [1])]).toEqual([5, 0]);
    const both = blendMasses([Float64Array.from([100, 100]), Float64Array.from([100, 0])], [1, 1]);
    expect(both[0]).toBeCloseTo(100);
    expect(both[1]).toBeLessThan(10);
    expect(both[1]).toBeGreaterThan(0);
  });
});

describe('translation evidence', () => {
  it('stems English crudely but consistently', () => {
    expect(stemEnglish('knows')).toBe(stemEnglish('know'));
    expect(stemEnglish('came')).toBe(stemEnglish('come'));
    expect(stemEnglish('stopped')).toBe('stop');
    expect([...englishStems("I don't know the answer.")]).toEqual(['know', 'answer']);
  });

  it('gives a confirmed lemma its share and rules out a refuted one', () => {
    const glosses = [['to be'], ['to know'], ['to inform']];
    const pairs = [
      ...Array.from({ length: 9 }, () => ({ tokens: ['sé'], en: 'I know that.' })),
      { tokens: ['sé'], en: 'Be good.' },
      // background sentences, so that "know" is not simply everywhere
      ...Array.from({ length: 60 }, () => ({ tokens: ['perro'], en: 'The dog sleeps.' })),
    ];
    const evidence = collectTranslationEvidence({
      pairs,
      candidates: (key) => (key === 'sé' ? [{ lemma: 0 }, { lemma: 1 }, { lemma: 2 }] : [{ lemma: 3 }]),
      glosses: (i) => glosses[i]!,
      contentWord: () => true,
    });
    const plan = evidence.plan('sé', [{ lemma: 0 }, { lemma: 1 }, { lemma: 2 }])!;
    expect(plan[0]!.cands).toEqual([{ lemma: 1 }]);
    expect(plan[0]!.share).toBeCloseTo(0.9);
    // "to be" cannot be tested and takes the rest; "to inform" never appears and is dropped
    expect(plan[1]!.cands).toEqual([{ lemma: 0 }]);
    expect(evidence.plan('otra', [{ lemma: 0 }, { lemma: 1 }])).toBeUndefined();
  });

  it('believes a function-word spelling is something else only on strong evidence', () => {
    const glosses = [['late'], ['afternoon'], ['badly'], ['evil'], ['yet'], ['gold']];
    const rep = (n: number, token: string, en: string) => Array.from({ length: n }, () => ({ tokens: [token], en }));
    const byKey: Record<string, number[]> = { tarde: [0, 1], mal: [2, 3], or: [4, 5] };
    const evidence = collectTranslationEvidence({
      pairs: [
        ...rep(6, 'tarde', 'It is late.'), ...rep(4, 'tarde', 'In the afternoon.'),
        ...rep(3, 'mal', 'An evil deed.'), ...rep(7, 'mal', 'It went wrong.'),
        ...rep(8, 'or', 'A gold ring.'), ...rep(2, 'or', 'Now, he left.'),
        ...rep(200, 'perro', 'The dog sleeps.'),
      ],
      candidates: (key) => byKey[key]?.map((lemma) => ({ lemma })),
      glosses: (i) => glosses[i]!,
      contentWord: (i) => i % 2 === 1,
      functionHeadword: (i) => i % 2 === 0,
    });
    const shares = (key: string) => evidence.plan(key, byKey[key]!.map((lemma) => ({ lemma, head: true })))?.map((p) => [p.cands.map((c) => c.lemma), Number(p.share.toFixed(2))]);
    expect(shares('tarde')).toEqual([[[0], 0.6], [[1], 0.4]]); // both readings confirmed
    expect(shares('mal')).toBeUndefined(); // the noun alone in 30% proves nothing: left to the rules
    expect(shares('or')).toEqual([[[5], 0.8], [[4], 0.2]]); // "gold" in most translations does
  });
});
