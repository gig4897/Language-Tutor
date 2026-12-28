import { describe, expect, it } from 'vitest';
import { ModelError } from '@/contracts';
import type { ContentPart, TutorModel } from '@/contracts';
import { createTutor } from './index';
import {
  FakeModel,
  fakeContent,
  fakeEngine,
  fakeTools,
  lexEntry,
  makeContext,
  makeItem,
  makeState,
} from './testing/fakes';
import type { FakePacks } from './testing/fakes';
import { ES_LEXICON, ES_PACKS, HI_LEXICON, ZH_LEXICON } from './testing/fixtures';

const IMAGE = 'data:image/jpeg;base64,AAAA';
function setup(
  model: TutorModel | null,
  packs: FakePacks = ES_PACKS,
  lexicon = packs.lexicon ?? ES_LEXICON,
  tools = fakeTools(lexicon),
) {
  return createTutor(
    {
      model,
      content: fakeContent({ ...packs, lexicon }),
      tools,
      engine: fakeEngine({ knownB: 0.9 }),
    },
    { now: () => 0 },
  );
}
const state = makeState('es');

describe('lens', () => {
  it('refuses helpfully when the connected model cannot see', async () => {
    const error = await setup(new FakeModel({ vision: false }))
      .lens({ mode: 'object', imageDataUrl: IMAGE, lang: 'es', state })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelError);
    expect(error).toMatchObject({ code: 'unsupported' });
    expect((error as ModelError).message).toContain('Fake model cannot read images');
    expect((error as ModelError).hint).toMatch(/Connect a model that can see images/);
    await expect(
      setup(null).lens({ mode: 'text', imageDataUrl: IMAGE, lang: 'es', state }),
    ).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('does not say "cannot" when the check for images simply got no answer', async () => {
    const error = await setup(new FakeModel({ vision: false, uncertain: ['vision'] }))
      .lens({ mode: 'text', imageDataUrl: IMAGE, lang: 'es', state })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'unsupported' });
    expect((error as ModelError).message).toBe(
      'It is not known yet whether Fake model can read images.',
    );
    expect((error as ModelError).message).not.toContain('cannot');
    expect((error as ModelError).hint).toMatch(/Test the connection again/);
  });

  it('text mode: sends the image, asks only for lines and meanings, and resolves candidates locally', async () => {
    const model = new FakeModel({ vision: true }).object('lens_text', {
      lines: [
        { text: 'Café con leche 45 pesos', en: 'Coffee with milk 45 pesos' },
        { text: 'Desayuno en la ventana', en: 'Breakfast at the window' },
        { text: 'Ordenador de Madrid', en: 'Computer from Madrid' },
      ],
    });
    const result = await setup(model).lens({
      mode: 'text',
      imageDataUrl: IMAGE,
      lang: 'es',
      state,
    });
    const call = model.last('lens_text')!;
    const parts = call.messages.at(-1)!.content as ContentPart[];
    expect(parts[0]).toEqual({ type: 'image', dataUrl: IMAGE });
    expect(call.prompt).toContain('Copy each line of Spanish text exactly as written');
    expect(call.prompt).not.toMatch(/lemma|gloss|dictionary/i);

    expect(result.mode).toBe('text');
    expect(result.via).toBe('vision-model');
    expect(result.lines!.map((l) => l.text)).toEqual([
      'Café con leche 45 pesos',
      'Desayuno en la ventana',
      'Ordenador de Madrid',
    ]);
    expect(result.lines![0]!.tokens.find((t) => t.surface === 'Café')).toMatchObject({
      known: true,
      gloss: 'coffee',
    });

    const byId = Object.fromEntries(result.candidates.map((c) => [c.itemId, c]));
    // Unknown words come first, most frequent first; then the ones the learner already knows.
    expect(result.candidates.slice(0, 3).map((c) => c.itemId)).toEqual([
      'lex:es:desayuno|noun',
      'lex:es:ventana|noun',
      'lex:es:ordenador|noun',
    ]);
    expect(byId['lex:es:desayuno|noun']).toMatchObject({
      alreadyKnown: false,
      text: { text: 'desayuno', en: 'breakfast' },
    });
    expect(byId['lex:es:desayuno|noun']!.entry?.rank).toBe(1500);
    expect(byId['lex:es:ordenador|noun']).toMatchObject({
      alreadyKnown: false,
      entry: null,
      text: { text: 'ordenador', en: 'computer' },
    }); // lemma and gloss from the wider dictionary
    expect(byId['lex:es:café|noun']).toMatchObject({ alreadyKnown: true });
    // Numbers and place names are not vocabulary.
    expect(result.candidates.some((c) => /45|Madrid/.test(c.text.text))).toBe(false);
    expect(new Set(result.candidates.map((c) => c.itemId)).size).toBe(result.candidates.length);
  });

  it('text mode: an image with no text in the language yields no lines and no candidates', async () => {
    const model = new FakeModel({ vision: true }).object('lens_text', { lines: [] });
    expect(
      await setup(model).lens({ mode: 'text', imageDataUrl: IMAGE, lang: 'es', state }),
    ).toEqual({ mode: 'text', lines: [], candidates: [], via: 'vision-model' });
  });

  it('object mode: names the object and resolves it against the lexicon', async () => {
    const model = new FakeModel({ vision: true }).object('lens_object', {
      name: 'Mesa',
      with_article: 'la mesa',
      en: 'desk',
      example: 'La mesa es grande.',
      example_en: 'The table is big.',
      confidence: 0.92,
      others: [
        { name: 'escritorio', en: 'desk' },
        { name: 'mesa', en: 'table' },
      ],
    });
    const result = await setup(model).lens({
      mode: 'object',
      imageDataUrl: IMAGE,
      lang: 'es',
      state,
    });
    expect(result.mode).toBe('object');
    const object = result.object!;
    // The meaning shown is the one the model gave for the thing it saw; the word list's entry
    // comes along with the candidate, as secondary.
    expect(object.label).toEqual({ text: 'Mesa', en: 'desk' });
    expect(result.candidates[0]!.entry?.glosses[0]).toBe('table');
    expect(object.withArticle).toBe('la mesa');
    expect(object.confidence).toBe(0.92);
    expect(object.example.text).toBe('La mesa es grande.');
    expect(object.example.tokens.filter((t) => t.isWord).every((t) => t.known)).toBe(true);
    expect(object.alternatives).toEqual([{ text: 'escritorio', en: 'desk' }]); // the duplicate of the label is dropped
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ itemId: 'lex:es:mesa|noun', alreadyKnown: true });
    expect(result.candidates[0]!.entry?.lemma).toBe('mesa');
  });

  it('object mode: an unknown, off-lexicon object is still an item, flagged as not yet known', async () => {
    const model = new FakeModel({ vision: true }).object('lens_object', {
      name: 'taza',
      with_article: '',
      en: 'mug',
      example: 'Quiero una taza.',
      example_en: 'I want a cup.',
      confidence: 55,
      others: [],
    });
    const result = await setup(model).lens({
      mode: 'object',
      imageDataUrl: IMAGE,
      lang: 'es',
      state,
    });
    expect(result.candidates[0]).toMatchObject({
      itemId: 'lex:es:taza|noun',
      entry: null,
      alreadyKnown: false,
    });
    expect(result.object!.label).toEqual({ text: 'taza', en: 'mug' });
    expect(result.object!.confidence).toBe(0.55); // a percentage is read as one
    expect(result.object!.withArticle).toBeUndefined();
  });

  it('object mode: recognises a word the learner captured and learned earlier', async () => {
    const learned = makeState('es', [
      makeItem('es', 'lex:es:taza|noun', { stage: 'known', source: 'lens-object' }),
    ]);
    const model = new FakeModel({ vision: true }).object('lens_object', {
      name: 'taza',
      with_article: 'la taza',
      en: 'cup',
      example: 'La taza es pequeña.',
      example_en: 'The cup is small.',
      confidence: 0.9,
      others: [],
    });
    const result = await setup(model).lens({
      mode: 'object',
      imageDataUrl: IMAGE,
      lang: 'es',
      state: learned,
    });
    expect(result.candidates[0]!.alreadyKnown).toBe(true);
  });

  it('object mode: builds the form to learn from the lexicon when the model gives none', async () => {
    const es = new FakeModel({ vision: true }).object('lens_object', {
      name: 'casa',
      with_article: 'casa',
      en: 'house',
      example: 'La casa es grande.',
      example_en: 'x',
      confidence: 0.8,
      others: [],
    });
    expect(
      (await setup(es).lens({ mode: 'object', imageDataUrl: IMAGE, lang: 'es', state })).object!
        .withArticle,
    ).toBe('la casa');

    const zh = new FakeModel({ vision: true }).object('lens_object', {
      name: '茶',
      with_article: '',
      en: 'tea',
      example: '我喜欢茶。',
      example_en: 'I like tea.',
      confidence: 0.8,
      others: [],
    });
    const result = await setup(zh, {}, ZH_LEXICON).lens({
      mode: 'object',
      imageDataUrl: IMAGE,
      lang: 'zh',
      state: makeState('zh'),
    });
    expect(result.object!.withArticle).toBe('一杯茶'); // measure word from the lexicon
    expect(result.object!.label.rom).toBe('chá'); // pinyin is never asked of the model
    expect(zh.last('lens_object')!.prompt).not.toContain('"rom"');
  });

  it('object mode: asks for romanisation only where it cannot always be computed, and labels Arabic as MSA', async () => {
    const hi = new FakeModel({ vision: true }).object('lens_object', {
      name: 'चाय',
      rom: 'chai',
      with_article: 'चाय (f)',
      en: 'tea',
      example: 'मैं चाय पीता हूँ।',
      example_en: 'I drink tea.',
      confidence: 0.9,
      others: [],
    });
    const result = await setup(hi, {}, HI_LEXICON).lens({
      mode: 'object',
      imageDataUrl: IMAGE,
      lang: 'hi',
      state: makeState('hi'),
    });
    expect(hi.last('lens_object')!.prompt).toContain('"rom":"<name in Latin letters>"');
    expect(result.object!.label).toEqual({ text: 'चाय', en: 'tea', rom: 'chai' });

    const arLex = [lexEntry('ar', 1, 'بيت', 'noun', 'house')];
    const ar = new FakeModel({ vision: true }).object('lens_object', {
      name: 'بَيْت',
      rom: 'bayt',
      with_article: 'البَيْت',
      en: 'house',
      example: 'هٰذَا بَيْتٌ.',
      example_en: 'This is a house.',
      confidence: 0.9,
      others: [],
    });
    const arResult = await setup(ar, {}, arLex).lens({
      mode: 'object',
      imageDataUrl: IMAGE,
      lang: 'ar',
      state: makeState('ar'),
    });
    expect(arResult.object!.label.variety).toBe('msa');
    expect(arResult.candidates[0]!.itemId).toBe('lex:ar:بيت|noun'); // vowelled name resolved against the unvowelled lexicon
    expect(ar.last('lens_object')!.prompt).toContain('Modern Standard Arabic');
  });

  it('reports a model that could not name anything as bad output, with a next step', async () => {
    const model = new FakeModel({ vision: true }).object('lens_object', {
      name: ' ',
      with_article: '',
      en: '',
      example: '',
      example_en: '',
      confidence: 0,
      others: [],
    });
    await expect(
      setup(model).lens({ mode: 'object', imageDataUrl: IMAGE, lang: 'es', state }),
    ).rejects.toMatchObject({ code: 'bad-output', hint: expect.stringContaining('centred') });
  });
});

describe('explain (rule 11: grounded in the vetted grammar pack)', () => {
  const context = makeContext('es', { level: 1.5, cefrLabel: 'A1' });

  it('retrieves the grammar point by its cues and has the model apply it — nothing else', async () => {
    const model = new FakeModel().object('explain', {
      note: 1,
      answer:
        'Here "estoy" is used because being tired is a passing state. "Soy" would describe what you are.',
    });
    const out = await setup(model).explain({
      lang: 'es',
      sentence: 'Yo estoy cansado.',
      question: 'Why estoy and not soy?',
      context,
    });
    expect(out).toEqual({
      answer:
        'Here "estoy" is used because being tired is a passing state. "Soy" would describe what you are.',
      grammarIds: ['gram:es:ser-vs-estar'],
      grounded: true,
    });
    const prompt = model.last('explain')!.prompt;
    expect(prompt).toContain('[1] Ser and estar');
    expect(prompt).toContain('Use **ser** for identity and lasting traits.'); // the vetted explanation is quoted to the model
    expect(prompt).toContain('using ONLY the notes');
    expect(prompt).toContain('Answer in English');
    expect(prompt).not.toContain('Saying what you like with gustar'); // unrelated points are not sent
  });

  it('answers in the target language from B2', async () => {
    const model = new FakeModel().object('explain', {
      note: 1,
      answer: 'Se usa "estoy" porque es un estado.',
    });
    await setup(model).explain({
      lang: 'es',
      sentence: 'Yo estoy cansado.',
      context: makeContext('es', { level: 4.2, cefrLabel: 'B2' }),
    });
    expect(model.last('explain')!.prompt).toContain('Answer in simple Spanish');
  });

  it('without a model, returns the matched point’s own summary', async () => {
    const out = await setup(null).explain({ lang: 'es', sentence: 'Me gusta el café.', context });
    expect(out.grounded).toBe(true);
    expect(out.grammarIds).toEqual(['gram:es:gustar']);
    expect(out.answer).toContain('With gustar, the thing liked is the subject');
    expect(out.answer).toContain('Me gusta el café. — I like coffee.');
  });

  it('falls back to the summary when the model call fails', async () => {
    const out = await setup(new FakeModel().object('explain', { nope: true })).explain({
      lang: 'es',
      sentence: 'Me gustan los perros.',
      context,
    });
    expect(out).toMatchObject({ grounded: true, grammarIds: ['gram:es:gustar'] });
  });

  it('says honestly that it has no vetted note when nothing matches — and never asks the model', async () => {
    const model = new FakeModel();
    const out = await setup(model).explain({
      lang: 'es',
      sentence: 'Quiero pan.',
      question: 'Why no article?',
      context,
    });
    expect(out.grounded).toBe(false);
    expect(out.grammarIds).toEqual([]);
    expect(out.answer).toContain("I don't have a vetted note on this");
    expect(out.answer).toContain('Quiero = to want; pan = bread'); // glosses are from the lexicon, so they are safe to give
    expect(model.calls).toHaveLength(0);
  });

  it('accepts the model’s verdict that none of the retrieved notes answers the question', async () => {
    const model = new FakeModel().object('explain', { note: 0, answer: '' });
    const out = await setup(model).explain({
      lang: 'es',
      sentence: 'La casa es grande.',
      question: 'Why does the adjective come after the noun?',
      context,
    });
    expect(out.grounded).toBe(false);
    expect(out.grammarIds).toEqual([]);
    expect(out.answer).toContain("I don't have a vetted note on this");
    expect(out.answer).toContain('Ser and estar');
  });

  it('ranks points by cue strength, and uses the question only to break ties among them', async () => {
    const model = new FakeModel().object('explain', { note: 1, answer: 'ok' });
    await setup(model).explain({
      lang: 'es',
      sentence: 'Me gusta el café y estoy feliz.',
      question: 'How does gustar work?',
      context,
    });
    const prompt = model.last('explain')!.prompt;
    expect(prompt.indexOf('[1] Saying what you like with gustar')).toBeGreaterThan(-1);
    expect(prompt.indexOf('[2] Ser and estar')).toBeGreaterThan(-1);
  });
});
