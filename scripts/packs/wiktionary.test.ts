import { describe, expect, it } from 'vitest';
import { cellPrior, headPrior, mergeLemma, parseEntry, type KaikkiEntry, type ParseOptions } from './lib/wiktionary';

const latin: ParseOptions = { lang: 'es', isToken: (k) => /^[a-zà-ÿ']+$/.test(k) };
const parse = (entry: KaikkiEntry, opts: ParseOptions = latin) => parseEntry(entry, 0, opts);

describe('parseEntry: lemmas and pointers', () => {
  it('reads a noun lemma with gender, IPA and single-token forms', () => {
    const { lemma, pointer } = parse({
      word: 'casa', pos: 'noun',
      senses: [{ glosses: ['house'], tags: ['feminine'] }],
      forms: [
        { form: 'casas', tags: ['plural'] },
        { form: 'casita', tags: ['diminutive'] },
        { form: 'es-noun', tags: ['inflection-template'] },
        { form: 'casa de campo', tags: ['plural'] },
      ],
      sounds: [{ ipa: '/ˈkasa/' }, { ipa: '[ˈka.sa]' }],
    });
    expect(pointer).toBeUndefined();
    expect(lemma).toMatchObject({ lemma: 'casa', pos: 'noun', gender: 'f', ipa: '/ˈkasa/', closed: false });
    expect([...lemma!.forms.keys()]).toEqual(['casas']);
  });

  it('turns an inflected form into a pointer with a paradigm-cell prior', () => {
    const { lemma, pointer } = parse({
      word: 'comió', pos: 'verb',
      senses: [{ glosses: ['third-person singular preterite indicative of comer'], tags: ['form-of', 'preterite', 'third-person', 'singular'], form_of: [{ word: 'comer' }] }],
    });
    expect(lemma).toBeUndefined();
    expect(pointer).toMatchObject({ key: 'comió', pos: 'verb', targets: ['comer'], alt: false });
    expect(pointer!.prior).toBeCloseTo(0.075);
  });

  it('ignores netspeak, misspellings and abbreviations as pointers', () => {
    const net = parse({ word: 'k', pos: 'conj', senses: [{ glosses: ['alternative form of que'], tags: ['alt-of', 'Internet'], alt_of: [{ word: 'que' }] }] });
    const abbr = parse({ word: 'E', pos: 'noun', senses: [{ glosses: ['abbreviation of este; east'], tags: ['alt-of', 'abbreviation'], alt_of: [{ word: 'este' }] }] });
    expect(net).toEqual({});
    expect(abbr).toEqual({});
  });

  it('drops letter names and affixes', () => {
    expect(parse({ word: 'e', pos: 'noun', senses: [{ glosses: ['The name of the Latin script letter E/e.'], tags: ['feminine'] }] })).toEqual({});
    expect(parse({ word: '-mente', pos: 'adv', senses: [{ glosses: ['-ly'] }] })).toEqual({});
  });

  it('uses the parent of a sub-sense, but not a heading or a cross-reference', () => {
    const dia = parse({ word: 'dia', pos: 'noun', senses: [{ glosses: ['day', 'period between sunrise and sunset'], tags: ['masculine'] }] }, { ...latin, lang: 'pt' });
    expect(dia.lemma!.senses[0]!.gloss).toBe('day');
    const fatah = parse(
      { word: 'فتاة', pos: 'noun', senses: [{ glosses: ['female equivalent of فَتًى (fatan)', 'young girl'] }] },
      { lang: 'ar', isToken: () => true },
    );
    expect(fatah.lemma!.senses[0]!.gloss).toBe('young girl');
  });
});

describe('parseEntry: function words', () => {
  it('keeps a pronoun form that has its own translation as a lemma', () => {
    const { lemma, pointer } = parse({
      word: 'me', pos: 'pron',
      senses: [{ glosses: ['accusative of yo: me'], tags: ['accusative', 'form-of'], form_of: [{ word: 'yo' }] }],
    });
    expect(lemma!.senses.map((s) => s.gloss)).toEqual(['me']);
    expect(lemma!.closed).toBe(true);
    expect(pointer).toBeUndefined();
  });

  it('keeps plain agreement forms of a determiner as forms', () => {
    const { lemma, pointer } = parse({
      word: 'los', pos: 'article',
      senses: [{ glosses: ['masculine plural of el (“the”)'], tags: ['form-of', 'masculine', 'plural'], form_of: [{ word: 'el' }] }],
    });
    expect(lemma).toBeUndefined();
    expect(pointer!.targets).toEqual(['el']);
  });

  it('lets an apocopic form borrow the glosses of its full form', () => {
    const { lemma } = parse({
      word: 'su', pos: 'det',
      senses: [{ glosses: ['apocopic form of suyo'], tags: ['alt-of', 'apocopic', 'abbreviation'], alt_of: [{ word: 'suyo' }] }],
    });
    expect(lemma!.senses[0]).toMatchObject({ inherit: 'suyo' });
  });

  it('folds French elided clitics into the full word', () => {
    const { lemma, pointer } = parse({ word: "j'", pos: 'pron', senses: [{ glosses: ['I'] }] }, { lang: 'fr', isToken: () => true });
    expect(lemma).toBeUndefined();
    expect(pointer).toMatchObject({ targets: ['je'], alt: true });
  });
});

describe('parseEntry: scripts and romanisation', () => {
  it('uses the vowelled Arabic headword and its romanisation', () => {
    const { lemma } = parse(
      {
        word: 'كتاب', pos: 'noun',
        senses: [{ glosses: ['book'], tags: ['masculine'] }],
        forms: [
          { form: 'كِتَاب', tags: ['canonical', 'masculine'] },
          { form: 'kitāb', tags: ['romanization'] },
          { form: 'كُتُب', tags: ['plural'], roman: 'kutub' },
          { form: 'الْكِتَاب', tags: ['definite', 'singular'], roman: 'al-kitāb' },
        ],
      },
      { lang: 'ar', isToken: (k) => /^[\u0621-\u064a]+$/.test(k) },
    );
    expect(lemma).toMatchObject({ lemma: 'كِتَاب', key: 'كتاب', rom: 'kitāb', gender: 'm' });
    expect([...lemma!.forms.keys()]).toEqual(['كتب', 'الكتاب']);
    expect(lemma!.formRom!.get('كتب')).toBe('kutub');
  });

  it('cleans the notes Wiktionary leaves inside Bengali table cells', () => {
    const { lemma } = parse(
      {
        word: 'বই', pos: 'noun',
        senses: [{ glosses: ['book'] }],
        forms: [
          { form: 'boi', tags: ['romanization'] },
          { form: 'বইকে  / boike (semantically definite))', tags: ['objective'] },
          { form: 'বইগুলো , boigulo (formal))', tags: ['plural'] },
          { form: 'আরও বই', tags: ['comparative'] },
        ],
      },
      { lang: 'bn', isToken: (k) => /^[\u0980-\u09e3]+$/.test(k) },
    );
    expect(lemma!.rom).toBe('boi');
    expect([...lemma!.forms.keys()]).toEqual(['বইকে', 'বইগুলো']);
  });

  it('accepts the Bengali defective verb stem as a lemma', () => {
    const { lemma } = parse({ word: 'আছ-', pos: 'verb', senses: [{ glosses: ['to have'] }] }, { lang: 'bn', isToken: () => true });
    expect(lemma!.word).toBe('আছ-');
  });
});

describe('priors and merging', () => {
  it('ranks common paradigm cells above rare ones', () => {
    const present3 = cellPrior('verb', ['indicative', 'present', 'third-person', 'singular']);
    expect(present3).toBeGreaterThan(cellPrior('verb', ['subjunctive', 'imperfect', 'third-person', 'singular']) * 10);
    expect(present3).toBeGreaterThan(cellPrior('verb', ['indicative', 'present', 'second-person', 'plural']));
    expect(cellPrior('verb', ['participle', 'past'])).toBe(0.08);
    expect(cellPrior('verb', ['participle', 'past', 'feminine'])).toBe(0.01);
    // Hindi: agreeing participles are the everyday finite forms
    expect(cellPrior('verb', ['habitual', 'participle', 'masculine', 'singular'])).toBe(0.15);
    // "first/third-person singular" is one syncretic form, not a rarer one
    expect(cellPrior('verb', ['imperfect', 'first-person', 'third-person'])).toBeCloseTo(0.045);
    expect(cellPrior('noun', ['plural'])).toBeLessThan(headPrior('noun'));
  });

  it('merges a second etymology into the first', () => {
    const a = parse({ word: 'era', pos: 'noun', senses: [{ glosses: ['era, age'] }], forms: [{ form: 'eras', tags: ['plural'] }] }).lemma!;
    const b = parse({ word: 'era', pos: 'noun', senses: [{ glosses: ['threshing floor'] }], sounds: [{ ipa: '/ˈeɾa/' }] }).lemma!;
    mergeLemma(a, b);
    expect(a.senses.map((s) => s.gloss)).toEqual(['era, age', 'threshing floor']);
    expect(a.ipa).toBe('/ˈeɾa/');
  });
});

describe('parseEntry: definitions that name another word without being tagged', () => {
  const bn: ParseOptions = { lang: 'bn', isToken: () => true };

  it('files an inflected Bengali form or a regional spelling under its base word', () => {
    const past = parse({ word: 'গিয়েছিল', pos: 'verb', senses: [{ glosses: ['চলিত past perfect second/third-person polite of যাওয়া'] }] }, bn);
    expect(past.lemma).toBeUndefined();
    expect(past.pointer).toMatchObject({ targets: ['যাওয়া'.normalize('NFC')], alt: false });
    const rarh = parse({ word: 'হিসেব', pos: 'noun', senses: [{ glosses: ['Rarh form of হিসাব (hiśab)'] }] }, bn);
    expect(rarh.lemma).toBeUndefined();
    expect(rarh.pointer).toMatchObject({ targets: ['হিসাব'], alt: true });
    // a word defined by a grammatical relation that is NOT a spelling label stays a lemma
    expect(parse({ word: 'na', pos: 'pron', senses: [{ glosses: ['feminine form of address'] }] }).lemma).toBeDefined();
  });

  it('marks the Brazilian standard spelling, tagged or not', () => {
    const br: ParseOptions = { ...latin, lang: 'pt', preferRegions: ['Brazil'] };
    const tagged = parse({ word: 'controle', pos: 'noun', senses: [{ glosses: ['Brazilian Portuguese standard form of controlo'], tags: ['Brazil', 'alt-of', 'standard'], alt_of: [{ word: 'controlo' }] }] }, br);
    const untagged = parse({ word: 'demônio', pos: 'noun', senses: [{ glosses: ['Brazilian Portuguese standard spelling of demónio'], tags: ['masculine'] }] }, br);
    expect(tagged.pointer).toMatchObject({ targets: ['controlo'], standard: true });
    expect(untagged.pointer).toMatchObject({ targets: ['demónio'], standard: true });
  });

  it('never takes a headword-line label for a romanisation', () => {
    const { lemma } = parse(
      { word: 'دجاج', pos: 'noun', senses: [{ glosses: ['chicken'] }], forms: [{ form: 'basilectal', tags: ['romanization'] }, { form: 'dajāj', tags: ['romanization'] }] },
      { lang: 'ar', isToken: () => true },
    );
    expect(lemma!.rom).toBe('dajāj');
  });
});
