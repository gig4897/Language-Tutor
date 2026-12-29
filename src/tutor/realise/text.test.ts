import { describe, expect, it } from 'vitest';
import { ModelError } from '@/contracts';
import type { LexEntry, StoryContent, TutorModel } from '@/contracts';
import { TutorError } from '../errors';
import { createTutor } from '../index';
import type { VerifiedStoryContent } from '../index';
import {
  answersPicking,
  FakeModel,
  fakeContent,
  fakeEngine,
  fakeTools,
  makeContext,
  makePlan,
  makeState,
} from '../testing/fakes';
import type { FakePacks } from '../testing/fakes';
import {
  AR_LEXICON,
  ES_CULTURE,
  ES_LEXICON,
  ES_PACKS,
  ES_SLANG,
  HI_LEXICON,
  ZH_LEXICON,
} from '../testing/fixtures';
import { factCheck } from './text';

function setup(
  model: TutorModel | null,
  packs: FakePacks = ES_PACKS,
  lexicon: LexEntry[] = ES_LEXICON,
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
const context = makeContext('es');
const text = (lines: Array<[string, string]>, title = 'El café') => ({
  title,
  title_en: 'The coffee',
  lines: lines.map(([t, en]) => ({ text: t, en })),
});
const QUESTIONS = {
  questions: [
    { q: 'What does Ana want?', a: 'A coffee', b: 'A dog', c: 'A book', answer: 'a' },
    { q: 'Where is the coffee?', a: 'On the table', b: 'In the street', c: 'At home', answer: 'a' },
  ],
};

const EASY = text([
  ['Ana quiere un café con leche.', 'Ana wants a coffee with milk.'],
  ['El café está en la mesa.', 'The coffee is on the table.'],
  ['Mi amigo come pan y bebe agua.', 'My friend eats bread and drinks water.'],
  ['La casa es grande y buena.', 'The house is big and good.'],
]);
const HARD = text([
  ['Ana quiere un café con leche.', 'Ana wants a coffee with milk.'],
  ['La ventana es grande.', 'The window is big.'],
  ['La jarra está en la mesa.', 'The jug is on the table.'],
]);

describe('story: verify → repair → gloss', () => {
  it('accepts a text inside the band on the first attempt and reports its coverage', async () => {
    const model = new FakeModel().object('text', EASY).object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(story.kind).toBe('story');
    expect(story.coverage).toBe(1);
    expect(story.verification).toMatchObject({
      source: 'model',
      attempts: 1,
      repaired: false,
      inBand: true,
      extraGlossed: [],
    });
    expect(model.count('text_repair')).toBe(0);
    expect(story.sentences).toHaveLength(4);
    expect(story.title).toEqual({ text: 'El café', en: 'The coffee' });
  });

  it('asks only for text and meaning, lists the allowed words, and never asks for glosses or tokens', async () => {
    const model = new FakeModel().object('text', EASY).object('questions', QUESTIONS);
    await setup(model).realise(
      makePlan('es', 'story', {
        newItemIds: ['lex:es:mercado|noun'],
        reviewItemIds: ['lex:es:café|noun'],
      }),
      state,
      context,
    );
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain('ALLOWED WORDS: el, de, ser');
    expect(prompt).toContain('mercado (market)');
    expect(prompt).toContain('Try to reuse some of these: café');
    expect(prompt).not.toMatch(/gloss|token|pinyin|lemma/i);
    expect(prompt).toContain(
      '"lines":[{"text":"<one Spanish sentence>","en":"<its English meaning>"}]',
    );
  });

  it('repairs once, naming the offending words, when the text is too hard', async () => {
    const model = new FakeModel()
      .object('text', HARD)
      .object('text_repair', EASY)
      .object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(model.count('text')).toBe(1);
    expect(model.count('text_repair')).toBe(1);
    const repair = model.last('text_repair')!.prompt;
    expect(repair).toContain('ventana');
    expect(repair).toContain('jarra');
    expect(story.verification).toMatchObject({ attempts: 2, repaired: true, inBand: true });
    expect(story.coverage).toBeGreaterThanOrEqual(0.95);
    expect(story.sentences.map((s) => s.text)).not.toContain('La ventana es grande.');
  });

  it('glosses what is still unknown after the repair instead of failing', async () => {
    const model = new FakeModel()
      .object('text', HARD)
      .object('text_repair', HARD)
      .object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(model.count('text_repair')).toBe(1); // exactly one repair, never a loop
    const glossed = story.sentences.flatMap((s) => s.tokens).filter((t) => t.isNew);
    expect(glossed.map((t) => t.surface).sort()).toEqual(['jarra', 'ventana']);
    expect(glossed.every((t) => !!t.gloss)).toBe(true);
    expect(story.coverage).toBeGreaterThanOrEqual(0.95);
    expect(story.verification.rawCoverage).toBeLessThan(0.95); // honest about what the model achieved
    expect(story.verification.extraGlossed.sort()).toEqual(['jarra', 'ventana']);
    expect(story.newItems.map((n) => n.itemId).sort()).toEqual([
      'lex:es:jarra|noun',
      'lex:es:ventana|noun',
    ]);
  });

  it('glosses only as many words as it takes to reach the band', async () => {
    const mostlyEasy = text([
      ...EASY.lines.map((l) => [l.text, l.en] as [string, string]),
      ['Ana tiene un perro y un gato.', 'Ana has a dog and a cat.'],
      ['Ella vive en una casa con su familia.', 'She lives in a house with her family.'],
      ['La ventana es grande y la jarra es pequeña.', 'The window is big and the jug is small.'],
    ]);
    const model = new FakeModel()
      .object('text', mostlyEasy)
      .object('text_repair', mostlyEasy)
      .object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as VerifiedStoryContent;
    // 2 unknown of 46 words = 95.7% raw: already in band, so nothing is force-glossed.
    expect(story.verification.extraGlossed).toEqual([]);
    expect(story.coverage).toBeGreaterThanOrEqual(0.95);
    expect(story.coverage).toBeLessThan(1);
  });

  it('weaves in new items, flags them, and lists the ones that actually appear', async () => {
    const withNew = text([
      ...EASY.lines.map((l) => [l.text, l.en] as [string, string]),
      ['Ana va al mercado.', 'Ana goes to the market.'],
    ]);
    const model = new FakeModel().object('text', withNew).object('questions', QUESTIONS);
    const plan = makePlan('es', 'story', {
      newItemIds: ['lex:es:mercado|noun', 'lex:es:desayuno|noun'],
    });
    const story = (await setup(model).realise(plan, state, context)) as StoryContent;
    expect(
      story.sentences.flatMap((s) => s.tokens).find((t) => t.surface === 'mercado'),
    ).toMatchObject({ isNew: true, gloss: 'market', known: false });
    expect(story.newItems.map((n) => n.itemId)).toEqual(['lex:es:mercado|noun']); // desayuno never appeared
    expect(story.newItems[0]!.text).toEqual({ text: 'mercado', en: 'market' });
    expect(story.coverage).toBe(1);
  });

  it('repairs when none of the requested new words made it into the text', async () => {
    const withNew = text([
      ...EASY.lines.map((l) => [l.text, l.en] as [string, string]),
      ['Ana va al mercado.', 'Ana goes to the market.'],
    ]);
    const model = new FakeModel()
      .object('text', EASY)
      .object('text_repair', withNew)
      .object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story', { newItemIds: ['lex:es:mercado|noun'] }),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(model.last('text_repair')!.prompt).toContain('must appear: mercado');
    expect(story.newItems.map((n) => n.itemId)).toEqual(['lex:es:mercado|noun']);
  });

  it('falls back to "sentence | meaning" lines when the model cannot produce JSON', async () => {
    const model = new FakeModel()
      .object('text', new ModelError('bad-output', 'no JSON'))
      .text(
        'El café | The coffee\nAna quiere un café. | Ana wants a coffee.\n- El café está en la mesa. | The coffee is on the table.\n2. Mi amigo come pan. | My friend eats bread.',
      )
      .object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(story.sentences.map((s) => s.text)).toEqual([
      'Ana quiere un café.',
      'El café está en la mesa.',
      'Mi amigo come pan.',
    ]);
    expect(story.sentences[2]!.en).toBe('My friend eats bread.');
    expect(story.title.text).toBe('El café');
    expect(story.verification.source).toBe('model');
  });

  it('drops the line the plain fallback was still writing when the token limit cut it off', async () => {
    const model = new FakeModel()
      .object('text', new ModelError('bad-output', 'no JSON'))
      .truncateNext()
      .text(
        'El café | The coffee\nAna quiere un café. | Ana wants a coffee.\nEl café está en la mesa. | The coffee is on the table.\nMi amigo come p',
      )
      .object('questions', QUESTIONS);
    const story = await setup(model).realise(makePlan('es', 'story'), state, context);
    expect((story as VerifiedStoryContent).sentences.map((s) => s.text)).toEqual([
      'Ana quiere un café.',
      'El café está en la mesa.',
    ]);
  });

  it('never shows a text it cannot verify: an English reply falls back to the packs', async () => {
    const english = text([
      ['Ana wants a coffee with milk today.', 'Ana wants a coffee with milk today.'],
      ['Her friend drinks water.', 'Her friend drinks water.'],
    ]);
    const model = new FakeModel()
      .object('text', english)
      .object('text_repair', english)
      .object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(story.verification.source).toBe('pack');
    expect(story.sentences.every((s) => s.tokens.every((t) => !t.isWord || t.known))).toBe(true);
  });

  it('shows an unreadable title in English rather than in words the learner does not know', async () => {
    const model = new FakeModel()
      .object('text', { ...EASY, title: 'La jarra misteriosa', title_en: 'The mysterious jug' })
      .object('questions', QUESTIONS);
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as StoryContent;
    expect(story.title).toEqual({ text: 'The mysterious jug', en: 'The mysterious jug' });
  });

  it('a learner who knows almost nothing gets first-lessons language, fully glossed, with no futile repair', async () => {
    const model = new FakeModel().object('text', EASY).object('questions', QUESTIONS);
    // Only "el" and "de" count as known (as with a freshly placed learner in the real engine).
    const tutor = createTutor({
      model,
      content: fakeContent(ES_PACKS),
      tools: fakeTools(ES_LEXICON),
      engine: fakeEngine({ knownIds: ['lex:es:el|det', 'lex:es:de|prep'] }),
    });
    const story = (await tutor.realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as VerifiedStoryContent;
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain('The learner is just starting');
    expect(prompt).toContain('Words they already know: el, de.');
    expect(prompt).not.toContain('ALLOWED WORDS');
    expect(model.count('text_repair')).toBe(0); // no rewrite could reach 95% of two words
    expect(story.verification).toMatchObject({ attempts: 1, repaired: false, inBand: true });
    expect(story.verification.rawCoverage).toBeLessThan(0.3);
    const words = story.sentences.flatMap((s) => s.tokens).filter((t) => t.isWord);
    const unknown = words.filter((t) => !t.known);
    expect(unknown.length).toBeGreaterThan(words.length * 0.6); // nearly everything is glossed
    expect(unknown.every((t) => !!t.gloss)).toBe(true);
    expect(story.verification.extraGlossed.length).toBeGreaterThan(8);
    expect(story.coverage).toBeGreaterThanOrEqual(0.95); // …so the unglossed remainder is in band
    // Glossed is not "new to learn": the plan allows three new words, and three are presented.
    const flagged = new Set(words.filter((t) => t.isNew).map((t) => t.itemIds[0] ?? t.surface));
    expect(flagged.size).toBe(3);
    expect(story.newItems).toHaveLength(3);
  });

  it('propagates an abort instead of falling back', async () => {
    const model = new FakeModel().object('text', new ModelError('aborted', 'stop'));
    await expect(
      setup(model).realise(makePlan('es', 'story'), state, context),
    ).rejects.toMatchObject({ code: 'aborted' });
  });
});

describe('comprehension questions', () => {
  it('shuffles options, keeps the answer, and asks in English below A2', async () => {
    const model = new FakeModel()
      .object('text', EASY)
      .object('questions', QUESTIONS)
      .object('questions_check', answersPicking(['A coffee', 'On the table']));
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as StoryContent;
    expect(story.questions).toHaveLength(2);
    for (const q of story.questions) {
      expect(q.options).toHaveLength(3);
      expect(q.question.text).toBe(q.question.en);
      expect(['reading', 'listening']).toContain(q.skill);
      expect(q.b).toBeGreaterThan(0);
    }
    expect(story.questions[0]!.options[story.questions[0]!.answerIndex]!.text).toBe('A coffee');
    expect(story.questions[1]!.options[story.questions[1]!.answerIndex]!.text).toBe('On the table');
    expect(model.last('questions')!.prompt).toContain('in English');
  });

  it('asks in the target language from A2, but drops to English if the learner could not read the question', async () => {
    const target = {
      questions: [
        {
          q: '¿Qué quiere Ana?',
          q_en: 'What does Ana want?',
          a: 'Un café',
          a_en: 'A coffee',
          b: 'Un perro',
          b_en: 'A dog',
          c: 'Un libro',
          c_en: 'A book',
          answer: 'a',
        },
        {
          q: '¿Dónde está la jarra?',
          q_en: 'Where is the jug?',
          a: 'En la ventana',
          a_en: 'In the window',
          b: 'En la calle',
          b_en: 'In the street',
          c: 'En casa',
          c_en: 'At home',
          answer: 'b',
        },
      ],
    };
    const model = new FakeModel()
      .object('text', EASY)
      .object('questions', target)
      .object('questions_check', answersPicking(['Un café', 'In the street']));
    const story = (await setup(model).realise(
      makePlan('es', 'story', { level: 2.3 }),
      state,
      makeContext('es', { level: 2.3, cefrLabel: 'A2' }),
    )) as StoryContent;
    expect(story.questions[0]!.question).toEqual({
      text: '¿Qué quiere Ana?',
      en: 'What does Ana want?',
    });
    expect(story.questions[0]!.options[story.questions[0]!.answerIndex]).toEqual({
      text: 'Un café',
      en: 'A coffee',
    });
    // "dónde", "jarra", "ventana" are unknown → this one is asked in English.
    expect(story.questions[1]!.question).toEqual({
      text: 'Where is the jug?',
      en: 'Where is the jug?',
    });
    expect(story.questions[1]!.options[story.questions[1]!.answerIndex]!.text).toBe(
      'In the street',
    );
  });

  it('answers its own questions blind and drops any whose key it cannot reproduce', async () => {
    // Second pass agrees on question 1 and picks a different option on question 2.
    const model = new FakeModel()
      .object('text', EASY)
      .object('questions', QUESTIONS)
      .object('questions_check', answersPicking(['A coffee', 'At home']));
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as StoryContent;
    expect(story.questions).toHaveLength(1);
    expect(story.questions[0]!.question.en).toBe('What does Ana want?');
    const check = model.last('questions_check')!.prompt;
    expect(check).toContain('1. What does Ana want?');
    expect(check).not.toContain('"answer"'); // the key is not shown to the second pass
    expect(check).toContain('{"answers":["<a|b|c>","<a|b|c>"]}');
  });

  it('uses locally built questions when the model’s keys cannot be confirmed at all', async () => {
    const disagree = new FakeModel()
      .object('text', EASY)
      .object('questions', QUESTIONS)
      .object('questions_check', { answers: ['?', 'not sure'] });
    const a = (await setup(disagree).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as StoryContent;
    expect(a.questions.every((q) => q.question.en.startsWith('What does this sentence say?'))).toBe(
      true,
    );
    const unchecked = new FakeModel().object('text', EASY).object('questions', QUESTIONS); // the check call itself fails
    const b = (await setup(unchecked).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as StoryContent;
    expect(b.questions.length).toBeGreaterThan(0);
    expect(b.questions.every((q) => q.question.en.startsWith('What does this sentence say?'))).toBe(
      true,
    );
  });

  it('builds meaning questions locally when the question call fails', async () => {
    const model = new FakeModel().object('text', EASY).object('questions', { questions: 'nope' });
    const story = (await setup(model).realise(
      makePlan('es', 'story'),
      state,
      context,
    )) as StoryContent;
    expect(story.questions.length).toBeGreaterThan(0);
    const q = story.questions[0]!;
    expect(q.question.en).toContain('What does this sentence say?');
    expect(EASY.lines.map((l) => l.en)).toContain(q.options[q.answerIndex]!.text);
    expect(new Set(q.options.map((o) => o.text)).size).toBe(3);
  });
});

describe('speedread (fluency: nothing new)', () => {
  it('drops lines with unknown words instead of glossing them', async () => {
    const mixed = text([
      ...EASY.lines.map((l) => [l.text, l.en] as [string, string]),
      ['Ana tiene un perro y un gato.', 'Ana has a dog and a cat.'],
      ['La ventana es grande.', 'The window is big.'],
    ]);
    const model = new FakeModel()
      .object('text', mixed)
      .object('text_repair', mixed)
      .object('questions', QUESTIONS);
    const read = (await setup(model).realise(
      makePlan('es', 'speedread', { newItemIds: ['lex:es:mercado|noun'] }),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(read.kind).toBe('speedread');
    expect(read.sentences.map((s) => s.text)).not.toContain('La ventana es grande.');
    expect(read.sentences.flatMap((s) => s.tokens).some((t) => t.isNew)).toBe(false);
    expect(read.coverage).toBe(1);
    expect(read.newItems).toEqual([]);
    expect(read.verification.droppedLines).toBe(1);
    expect(model.last('text')!.prompt).toContain('No new or unusual words at all.');
    expect(model.last('text')!.prompt).not.toContain('mercado');
  });

  it('works without a model from fully known pack sentences', async () => {
    const read = (await setup(null).realise(
      makePlan('es', 'speedread'),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(read.verification.source).toBe('pack');
    expect(read.sentences.length).toBeGreaterThanOrEqual(2);
    expect(read.coverage).toBe(1);
    expect(read.sentences.every((s) => s.en.length > 0)).toBe(true);
  });
});

describe('story without a model', () => {
  it('reads sentences from the packs, with locally built questions', async () => {
    const plan = makePlan('es', 'story', {
      reviewItemIds: ['lex:es:café|noun', 'lex:es:amigo|noun'],
      newItemIds: ['lex:es:mercado|noun'],
    });
    const story = (await setup(null).realise(plan, state, context)) as VerifiedStoryContent;
    expect(story.verification.source).toBe('pack');
    expect(story.coverage).toBeGreaterThanOrEqual(0.95);
    expect(story.sentences.map((s) => s.text)).toContain('El café está en la mesa.');
    expect(story.newItems.map((n) => n.itemId)).toEqual(['lex:es:mercado|noun']);
    expect(story.questions.length).toBeGreaterThan(0);
  });

  it('fails clearly when there is truly nothing to fall back on', async () => {
    const bare = setup(null, { lexicon: [] }, []);
    await expect(bare.realise(makePlan('es', 'story'), state, context)).rejects.toBeInstanceOf(
      TutorError,
    );
    await expect(bare.realise(makePlan('es', 'story'), state, context)).rejects.toMatchObject({
      code: 'needs-model',
    });
  });
});

describe('culture and slang (rule 14: only what the packs say)', () => {
  const CULTURE_OK = text(
    [
      [
        'En México la familia habla mucho en la mesa.',
        'In Mexico the family talks a lot at the table.',
      ],
      ['Este tiempo se llama sobremesa.', 'This time is called sobremesa.'],
    ],
    'La sobremesa',
  );
  const plan = makePlan('es', 'culture', { seed: { cultureId: ES_CULTURE.id } });

  it('conveys the note, returns provenance, and pre-glosses the key terms', async () => {
    const model = new FakeModel().object('text', CULTURE_OK).object('questions', QUESTIONS);
    const content = (await setup(model).realise(plan, state, context)) as VerifiedStoryContent;
    expect(content.kind).toBe('culture');
    expect(content.culture).toBe(ES_CULTURE);
    expect(content.provenance).toEqual({
      asOf: '2026-11-01',
      sources: ['https://example.org/sobremesa'],
    });
    expect(content.title).toEqual({ text: 'La sobremesa', en: 'Sobremesa' });
    const term = content.sentences.flatMap((s) => s.tokens).find((t) => t.surface === 'sobremesa')!;
    expect(term).toMatchObject({
      isNew: true,
      gloss: 'time spent talking at the table after a meal',
    });
    expect(content.newItems.map((n) => n.itemId)).toEqual(['lex:es:sobremesa|noun']);
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain(ES_CULTURE.en);
    expect(prompt).toContain('Say only what the FACTS say');
  });

  it('never attaches an image from another country', async () => {
    const model = new FakeModel().object('text', CULTURE_OK).object('questions', QUESTIONS);
    const content = (await setup(model).realise(plan, state, context)) as StoryContent;
    expect(content.image).toBeUndefined(); // the note is about MX; its image is tagged ES
  });

  it('repairs, then removes, lines that add a number or a name the note does not contain', async () => {
    const invented = text(
      [
        ...CULTURE_OK.lines.map((l) => [l.text, l.en] as [string, string]),
        ['Desde 1850, Frida habla en la mesa.', 'Since 1850, Frida talks at the table.'],
      ],
      'La sobremesa',
    );
    const model = new FakeModel()
      .object('text', invented)
      .object('text_repair', invented)
      .object('questions', QUESTIONS);
    const content = (await setup(model).realise(plan, state, context)) as VerifiedStoryContent;
    const repair = model.last('text_repair')!.prompt;
    expect(repair).toContain('1850');
    expect(repair).toContain('Frida');
    expect(content.sentences.map((s) => s.text)).toEqual(CULTURE_OK.lines.map((l) => l.text));
    expect(content.verification.droppedLines).toBe(1);
  });

  it('factCheck accepts what the note says, in digits or words, and related word forms', () => {
    const check = factCheck('es', ES_CULTURE);
    expect(
      check({
        text: 'En México hablan 2 horas.',
        en: 'In Mexico they talk for 2 hours on Sunday.',
      }),
    ).toEqual([]);
    expect(check({ text: 'Los mexicanos hablan.', en: 'The Mexican people talk.' })).toEqual([]);
    expect(check({ text: 'En España también.', en: 'In Spain too, since 1900.' })).toEqual([
      '1900',
      'Spain',
    ]);
  });

  it('without a model: the vetted note with its key terms and provenance', async () => {
    const content = (await setup(null).realise(plan, state, context)) as VerifiedStoryContent;
    expect(content.culture).toBe(ES_CULTURE);
    expect(content.provenance?.asOf).toBe('2026-11-01');
    expect(content.sentences.map((s) => s.text)).toEqual(['sobremesa']);
    expect(content.verification.source).toBe('pack');
  });

  it('slang: a short dialogue around the vetted entry, with "as of" provenance', async () => {
    const dialogue = {
      title: 'x',
      title_en: 'x',
      lines: [
        { speaker: 'Ana', text: 'Mi casa es nueva.', en: 'My house is new.' },
        { speaker: 'Luis', text: '¡Qué padre!', en: 'How cool!' },
      ],
    };
    const model = new FakeModel().object('text', dialogue).object('questions', QUESTIONS);
    const content = (await setup(model).realise(
      makePlan('es', 'culture', { seed: { slangId: ES_SLANG.id } }),
      state,
      context,
    )) as VerifiedStoryContent;
    expect(content.slang).toBe(ES_SLANG);
    expect(content.provenance).toEqual({ asOf: '2026-10-15', sources: ES_SLANG.sources });
    expect(content.sentences[1]).toMatchObject({ speaker: 'Luis', text: '¡Qué padre!' });
    expect(content.sentences[1]!.tokens.find((t) => t.isWord)).toMatchObject({
      isNew: true,
      gloss: 'how cool, awesome',
      itemIds: ['slang:es:que-padre'],
    });
    expect(content.newItems.map((n) => n.itemId)).toEqual(['slang:es:que-padre']);
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain('how cool, awesome');
    expect(prompt).toContain('Do not use any other slang');
  });

  it('slang without a model, or offensive slang with one: only the vetted example', async () => {
    const plan2 = makePlan('es', 'culture', { seed: { slangId: ES_SLANG.id } });
    const content = (await setup(null).realise(plan2, state, context)) as StoryContent;
    expect(content.sentences.map((s) => s.text)).toEqual([ES_SLANG.example.text]);
    expect(content.provenance?.asOf).toBe('2026-10-15');

    const model = new FakeModel();
    const offensive = { ...ES_SLANG, offensiveness: 3 as const };
    const again = (await setup(model, { ...ES_PACKS, slang: [offensive] }).realise(
      plan2,
      state,
      context,
    )) as StoryContent;
    expect(model.calls).toHaveLength(0); // never generates productive use of offensive slang
    expect(again.sentences.map((s) => s.text)).toEqual([ES_SLANG.example.text]);
  });

  it('refuses to invent culture when the seed is missing from the packs', async () => {
    const model = new FakeModel().object('text', CULTURE_OK);
    await expect(
      setup(model).realise(
        makePlan('es', 'culture', { seed: { cultureId: 'cult:es:unknown' } }),
        state,
        context,
      ),
    ).rejects.toMatchObject({ code: 'missing-content' });
    expect(model.calls).toHaveLength(0);
  });
});

describe('per-language prompts', () => {
  it('Chinese: asks for characters only, counts length in characters, romanises locally', async () => {
    const model = new FakeModel()
      .object('text', {
        title: '茶',
        title_en: 'Tea',
        lines: [
          { text: '小明喜欢喝茶。', en: 'Xiao Ming likes drinking tea.' },
          { text: '茶很好。', en: 'The tea is very good.' },
        ],
      })
      .object('questions', QUESTIONS);
    const story = (await setup(model, {}, ZH_LEXICON).realise(
      makePlan('zh', 'story'),
      makeState('zh'),
      makeContext('zh'),
    )) as StoryContent;
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain('Simplified Chinese characters only');
    expect(prompt).toContain('40 characters');
    expect(prompt).not.toContain('"rom"');
    expect(story.sentences[0]!.rom).toContain('xǐhuan');
    expect(story.coverage).toBe(1);
  });

  it('Hindi: asks for romanisation per line and uses it when there is no local romaniser', async () => {
    const model = new FakeModel()
      .object('text', {
        title: 'चाय',
        title_en: 'Tea',
        lines: [{ text: 'मैं चाय पीता हूँ।', rom: 'main chai peeta hoon', en: 'I drink tea.' }],
      })
      .object('questions', QUESTIONS);
    const story = (await setup(model, {}, HI_LEXICON).realise(
      makePlan('hi', 'story'),
      makeState('hi'),
      makeContext('hi'),
    )) as StoryContent;
    expect(model.last('text')!.prompt).toContain('"rom":"<the same sentence in Latin letters>"');
    expect(model.last('text')!.prompt).toContain('Devanagari script only');
    expect(story.sentences[0]!.rom).toBe('main chai peeta hoon');
  });

  it('Arabic: asks for the plan’s vowelling in Modern Standard Arabic and labels the variety', async () => {
    const model = new FakeModel()
      .object('text', {
        title: 'بَيْتٌ',
        title_en: 'A house',
        lines: [{ text: 'هٰذَا بَيْتٌ كَبِيرٌ.', rom: 'hādhā baytun kabīrun', en: 'This is a big house.' }],
      })
      .object('questions', QUESTIONS);
    const story = (await setup(model, {}, AR_LEXICON).realise(
      makePlan('ar', 'story', { constraints: { vowelling: 'full' } }),
      makeState('ar'),
      makeContext('ar'),
    )) as StoryContent;
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain('Modern Standard Arabic');
    expect(prompt).toContain('FULL vowel marks');
    expect(story.title.variety).toBe('msa');
    expect(story.coverage).toBe(1);

    const partial = new FakeModel()
      .object('text', {
        title: 'بيت',
        title_en: 'A house',
        lines: [{ text: 'هذا بيت كبير.', rom: 'x', en: 'This is a big house.' }],
      })
      .object('questions', QUESTIONS);
    await setup(partial, {}, AR_LEXICON).realise(
      makePlan('ar', 'story', { constraints: { vowelling: 'none' } }),
      makeState('ar'),
      makeContext('ar'),
    );
    expect(partial.last('text')!.prompt).toContain('without vowel marks');
  });
});
