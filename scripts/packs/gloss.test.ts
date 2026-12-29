import { describe, expect, it } from 'vitest';
import {
  cleanGlossText, contractionGloss, extractTailGloss, isCognate, isDescriptive, isMetaGloss, isPointerGloss, pickGlosses, senseDemotion, shorten,
  splitPieces, unwrapParenthetical,
} from './lib/gloss';

describe('cleanGlossText', () => {
  it('strips labels in brackets, wiki markup, quotes and trailing punctuation', () => {
    expect(cleanGlossText('(transitive, chess) to capture a piece.')).toBe('to capture a piece');
    expect(cleanGlossText("[[house|home]] ''of'' a person [with dative]")).toBe('home of a person');
    expect(cleanGlossText('of the, from the (+ a masculine noun in singular).')).toBe('of the, from the');
    expect(cleanGlossText('“hello” (informal (very))')).toBe('hello');
  });

  it('keeps the translation out of "translating into English as …" descriptions', () => {
    expect(cleanGlossText("The most common adverb of negation in French, typically translating into English as not, don't, doesn't, etc.")).toBe(
      "not, don't, doesn't",
    );
  });

  it('unwraps a definition that is nothing but a bracket', () => {
    expect(cleanGlossText('(question particle)')).toBe('');
    expect(unwrapParenthetical('(question particle)')).toBe('question particle');
    expect(unwrapParenthetical('to eat (food)')).toBe('to eat (food)');
  });
});

describe('shorten and splitPieces', () => {
  it('keeps at most two alternatives and one spelling', () => {
    expect(shorten('labor, effort, work')).toBe('labor, effort');
    expect(shorten('favor/favour')).toBe('favor');
  });

  it('prefers one-word equivalents over a long paraphrase', () => {
    expect(shorten('to mark on a surface, to write, to inscribe')).toBe('to write, to inscribe');
  });

  it('does not end on a dangling function word', () => {
    const cut = shorten('used after an attribute when it qualifies a following noun phrase');
    expect(cut.length).toBeLessThanOrEqual(34);
    expect(cut).not.toMatch(/\b(?:when|it|a|the|of)$/);
  });

  it('puts translations before grammar descriptions', () => {
    expect(splitPieces('first-person singular pronoun in the nominative case; I')).toEqual(['I', 'first-person singular pronoun']);
    expect(splitPieces('who; that')).toEqual(['who', 'that']);
    expect(isDescriptive('Makes any phrase into a noun')).toBe(true);
    expect(isDescriptive('a female given name')).toBe(true);
    expect(isDescriptive('to give')).toBe(false);
  });
});

describe('pickGlosses', () => {
  const comer = [
    { gloss: 'to eat', tags: [] },
    { gloss: '(Spain) to have lunch', tags: ['Spain'] },
    { gloss: '(colloquial) to eat away, corrode', tags: ['colloquial'] },
    { gloss: '(transitive, chess) to capture a piece', tags: ['transitive'], topics: ['chess'] },
    { gloss: 'to have sexual intercourse', tags: ['Mexico'] },
    { gloss: '(obsolete) to itch', tags: ['obsolete'] },
  ];

  it('orders plain senses first, caps marked ones and drops obsolete and explicit ones', () => {
    const { glosses, bestScore } = pickGlosses(comer, { preferRegions: ['Mexico'] });
    expect(glosses[0]).toBe('to eat');
    expect(glosses.length).toBeLessThanOrEqual(4);
    expect(glosses).not.toContain('to itch');
    expect(glosses.join(' ')).not.toMatch(/sexual/);
    expect(bestScore).toBe(0);
  });

  it('lists every sense in the dictionary view', () => {
    const { glosses } = pickGlosses(comer, { max: 6, wide: true, keepPointers: true });
    expect(glosses).toContain('to have sexual intercourse');
  });

  it('does not let a subject label demote the first sense', () => {
    const mano = [
      { gloss: 'hand', tags: ['feminine'], topics: ['anatomy'] },
      { gloss: 'front foot', tags: ['feminine'] },
    ];
    expect(pickGlosses(mano).glosses).toEqual(['hand', 'front foot']);
  });

  it('marks a lemma with only rare senses as weak (score 2) and skips pure cross-references', () => {
    expect(pickGlosses([{ gloss: 'here is', tags: ['literary'] }]).bestScore).toBe(2);
    expect(pickGlosses([{ gloss: 'alternative spelling of éste', tags: [] }]).glosses).toEqual([]);
    expect(isPointerGloss('plural of casa')).toBe(true);
    expect(isPointerGloss('see (diocese)')).toBe(false);
  });

  it('treats a sense of the taught variety as unmarked and other regions as marked', () => {
    expect(senseDemotion({ gloss: 'x', tags: ['Brazil'] }, ['Brazil'])).toBe(0);
    expect(senseDemotion({ gloss: 'x', tags: ['Portugal'] }, ['Brazil'])).toBe(1);
    expect(senseDemotion({ gloss: 'x', tags: ['Honduras'] }, ['Mexico'])).toBe(2);
    expect(senseDemotion({ gloss: 'x', tags: ['archaic'] })).toBe(9);
  });
});

describe('function-word definitions', () => {
  it('recovers the translation after a pointer', () => {
    expect(extractTailGloss('accusative of yo: me', ['yo'])).toBe('me');
    expect(extractTailGloss('accusative of ellos; them', ['ellos'])).toBe('them');
    expect(extractTailGloss('apocopic form of mío, my', ['mío'])).toBe('my');
    expect(extractTailGloss('feminine singular of un', ['un'])).toBeUndefined();
    expect(extractTailGloss('accusative of ella, ello and usted', ['ella', 'ello', 'usted'])).toBeUndefined();
  });

  it('glosses contractions', () => {
    expect(contractionGloss('contraction of de + le (“of the”)')).toBe('of the');
    expect(contractionGloss('contraction of à + les')).toBe('à + les');
  });
});

describe('isCognate', () => {
  it('spots look-alikes with the same meaning', () => {
    expect(isCognate('hospital', ['hospital'])).toBe(true);
    expect(isCognate('importante', ['important'])).toBe(true);
    expect(isCognate('familia', ['family'])).toBe(true);
    expect(isCognate('casa', ['house'])).toBe(false);
    expect(isCognate('pan', ['pan'])).toBe(false); // too short to be sure
  });
});

describe('glosses that teach nothing', () => {
  const pick = (...glosses: string[]) => pickGlosses(glosses.map((gloss) => ({ gloss, tags: [] }))).glosses;

  it('drops meta-descriptions and keeps concrete senses', () => {
    expect(pick('any of several objects that resemble an apple', 'apple')).toEqual(['apple']);
    for (const g of ['a kind of', 'used in certain expressions', 'various plants', 'Figurative senses', 'In reduplication']) expect(isMetaGloss(g)).toBe(true);
    for (const g of ['various, diverse', 'other', 'other people', 'a kind of bread', 'in custody', 'part of a book']) expect(isMetaGloss(g)).toBe(false);
  });

  it('treats spelling variants as pointers', () => {
    expect(isPointerGloss('Brazilian Portuguese standard spelling of demónio')).toBe(true);
    expect(isPointerGloss('pre-reform spelling of ideia')).toBe(true);
    expect(isPointerGloss('alternative form of cuan')).toBe(true);
    expect(isPointerGloss('standard, model')).toBe(false);
  });

  it('cuts cross-references and asides, and does not repeat a wording', () => {
    expect(shorten('girl, female equivalent of niño')).toBe('girl');
    expect(shorten('bird, especially a perching bird')).toBe('bird');
    expect(pick('to marry, to wed', 'to marry', 'to match')).toEqual(['to marry, to wed', 'to match']);
  });
});
