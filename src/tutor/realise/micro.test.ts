/**
 * Beginners' readings (rule 3), the cap on what a text presents as new, and readings built
 * from the packs with no model. Scripted models; no network.
 */
import { describe, expect, it } from 'vitest';
import type { CultureNote, LexEntry, Sentence, TextToken } from '@/contracts';
import { TutorError } from '../errors';
import { createTutor } from '../index';
import type { VerifiedStoryContent } from '../index';
import {
  FakeModel,
  fakeContent,
  fakeEngine,
  fakeTools,
  makeContext,
  makeItem,
  makePlan,
  makeState,
} from '../testing/fakes';
import { ES_CULTURE, ES_LEXICON, ES_PACKS } from '../testing/fixtures';
import { MICRO_MAX_FRESH, freshTypes } from './micro';

const context = makeContext('es', { level: 0.3, cefrLabel: 'pre-A1' });
const NOTHING = makeState('es');

/** A tutor for a learner who knows only what `knownIds` says (and what their state tracks). */
function tutorFor(model: FakeModel | null, knownIds: string[] = [], lexicon: LexEntry[] = ES_LEXICON, packs = ES_PACKS) {
  return createTutor(
    {
      model,
      content: fakeContent({ ...packs, lexicon }),
      tools: fakeTools(lexicon),
      engine: fakeEngine({ knownIds }),
    },
    { now: () => 0 },
  );
}

const words = (sentences: readonly Sentence[]): TextToken[] =>
  sentences.flatMap((s) => s.tokens).filter((t) => t.isWord);
const newTypes = (sentences: readonly Sentence[]): string[] => [
  ...new Set(
    words(sentences)
      .filter((t) => t.isNew)
      .map((t) => t.itemIds[0] ?? t.surface),
  ),
];

const text = (lines: Array<[string, string]>) => ({
  title: 'El café',
  title_en: 'The coffee',
  lines: lines.map(([t, en]) => ({ text: t, en })),
});
const LONG = text([
  ['Quiero un café.', 'I want a coffee.'],
  ['El café es bueno.', 'The coffee is good.'],
  ['Mi amigo come pan y bebe agua.', 'My friend eats bread and drinks water.'],
  ['La casa es grande y buena.', 'The house is big and good.'],
]);
const QUESTIONS = {
  questions: [
    { q: 'What does the person want?', a: 'A coffee', b: 'A tea', c: 'Some water', answer: 'a' },
  ],
};

const microPlan = (patch: Parameters<typeof makePlan>[2] = {}) =>
  makePlan('es', 'story', {
    level: 0.3,
    newItemIds: ['lex:es:querer|verb', 'lex:es:café|noun'],
    ...patch,
    constraints: { maxNewItems: 5, lengthTokens: 14, ...patch.constraints },
  });

describe('below A1 a reading is a micro-text', () => {
  it('asks the model for exactly two short sentences, and cuts whatever comes back to that', async () => {
    const model = new FakeModel().object('text', LONG).object('questions', QUESTIONS);
    // The learner knows the two articles and nothing else.
    const story = (await tutorFor(model, ['lex:es:el|det', 'lex:es:un|det']).realise(
      microPlan(),
      NOTHING,
      context,
    )) as VerifiedStoryContent;
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain('EXACTLY two sentences, each of at most 6 words');
    expect(prompt).toContain('at most two words the learner may not know yet');
    expect(prompt).not.toMatch(/About \d+ words in total/);

    expect(story.verification.source).toBe('model');
    expect(story.sentences.map((s) => s.text)).toEqual(['Quiero un café.', 'El café es bueno.']);
    // Five never-met words at most, the plan's new words among them.
    const fresh = freshTypes('es', NOTHING, story.sentences);
    expect(fresh.length).toBeLessThanOrEqual(MICRO_MAX_FRESH);
    expect(fresh).toEqual(expect.arrayContaining(['lex:es:querer|verb', 'lex:es:café|noun']));
    expect(newTypes(story.sentences).length).toBeLessThanOrEqual(5);
    expect(story.newItems.length).toBeLessThanOrEqual(5);
    expect(story.newItems.slice(0, 2).map((n) => n.itemId)).toEqual([
      'lex:es:querer|verb',
      'lex:es:café|noun',
    ]);
    // Every word the learner does not know can be tapped for its meaning.
    expect(words(story.sentences).filter((t) => !t.known).every((t) => !!t.gloss)).toBe(true);
    // A micro-text gets one question, not two.
    expect(story.questions.length).toBeLessThanOrEqual(1);
  });

  it('keeps only the first sentence when two would carry more than five never-met words', async () => {
    const model = new FakeModel()
      .object(
        'text',
        text([
          ['Quiero un café.', 'I want a coffee.'],
          ['Mi amigo come pan y bebe agua.', 'My friend eats bread and drinks water.'],
        ]),
      )
      .object('questions', QUESTIONS);
    const story = (await tutorFor(model).realise(
      microPlan(),
      NOTHING,
      context,
    )) as VerifiedStoryContent;
    expect(story.sentences.map((s) => s.text)).toEqual(['Quiero un café.']);
    expect(story.verification.source).toBe('model');
    expect(story.newItems.every((n) => story.sentences[0]!.tokens.some((t) => t.itemIds.includes(n.itemId)))).toBe(true);
  });

  it('does not show a text whose first sentence alone is too much: the packs take over', async () => {
    const model = new FakeModel().object(
      'text',
      text([
        ['Mi amigo come pan y bebe agua en la casa grande.', 'My friend eats bread and drinks water in the big house.'],
        ['Quiero un café.', 'I want a coffee.'],
      ]),
    );
    const story = (await tutorFor(model).realise(
      microPlan(),
      NOTHING,
      context,
    )) as VerifiedStoryContent;
    expect(story.verification.source).toBe('pack');
    expect(story.sentences.length).toBeLessThanOrEqual(2);
    expect(freshTypes('es', NOTHING, story.sentences).length).toBeLessThanOrEqual(MICRO_MAX_FRESH);
  });

  it('a learner past A1 is not held to two sentences', async () => {
    const model = new FakeModel().object('text', LONG).object('questions', QUESTIONS);
    const story = (await tutorFor(model, [], ES_LEXICON).realise(
      makePlan('es', 'story', { level: 1.2 }),
      NOTHING,
      makeContext('es'),
    )) as VerifiedStoryContent;
    expect(story.sentences).toHaveLength(4);
    expect(model.last('text')!.prompt).not.toContain('EXACTLY two sentences');
  });
});

describe('a text presents at most maxNewItems words as new', () => {
  it('the words it was built around come first; the rest keep their gloss and lose the flag', async () => {
    const model = new FakeModel().object('text', LONG).object('questions', QUESTIONS);
    const plan = makePlan('es', 'story', {
      level: 1.2,
      newItemIds: ['lex:es:pan|noun', 'lex:es:agua|noun'],
      constraints: { maxNewItems: 3 },
    });
    const story = (await tutorFor(model).realise(plan, NOTHING, makeContext('es'))) as VerifiedStoryContent;
    // The learner knows nothing, so nearly every word had to be glossed …
    const all = words(story.sentences);
    const unknown = all.filter((t) => !t.known);
    expect(unknown.length).toBeGreaterThan(all.length * 0.6);
    expect(unknown.every((t) => !!t.gloss)).toBe(true);
    // … but only three are presented as new to learn, the plan's own two first.
    expect(newTypes(story.sentences)).toHaveLength(3);
    expect(story.newItems).toHaveLength(3);
    expect(story.newItems.slice(0, 2).map((n) => n.itemId)).toEqual([
      'lex:es:pan|noun',
      'lex:es:agua|noun',
    ]);
    expect(newTypes(story.sentences).sort()).toEqual(story.newItems.map((n) => n.itemId).sort());
    // What was glossed to make the text readable is still reported.
    expect(story.verification.extraGlossed.length).toBeGreaterThan(3);
  });

  it('a word the learner is already working on is never presented as new', async () => {
    const model = new FakeModel().object('text', LONG).object('questions', QUESTIONS);
    const working = makeState('es', [makeItem('es', 'lex:es:café|noun', { stage: 'learning' })]);
    const plan = makePlan('es', 'story', { level: 1.2, constraints: { maxNewItems: 8 } });
    const story = (await tutorFor(model).realise(plan, working, makeContext('es'))) as VerifiedStoryContent;
    const cafe = words(story.sentences).filter((t) => t.itemIds.includes('lex:es:café|noun'));
    expect(cafe.length).toBeGreaterThan(0);
    expect(cafe.every((t) => !t.isNew && !!t.gloss)).toBe(true);
    expect(story.newItems.map((n) => n.itemId)).not.toContain('lex:es:café|noun');
  });
});

describe('culture readings hold to the same cap', () => {
  const NOTE: CultureNote = {
    ...ES_CULTURE,
    id: 'cult:es:mercado',
    title: 'At the market',
    keyTerms: [
      { text: 'mercado', en: 'market' },
      { text: 'puesto', en: 'stall' },
      { text: 'regatear', en: 'to haggle' },
      { text: 'marchante', en: 'regular customer / seller' },
      { text: 'pilón', en: 'a little extra thrown in' },
      { text: 'tianguis', en: 'open-air market' },
      { text: 'antojito', en: 'street snack' },
    ],
  };
  const packs = { ...ES_PACKS, culture: [NOTE] };

  it('with no model: the note as written, its first five terms below A1, provenance and all', async () => {
    const plan = makePlan('es', 'culture', {
      level: 0.2,
      needsModel: false,
      seed: { cultureId: NOTE.id },
      constraints: { maxNewItems: 5 },
    });
    const culture = (await tutorFor(null, [], ES_LEXICON, packs).realise(
      plan,
      NOTHING,
      context,
    )) as VerifiedStoryContent;
    expect(culture.kind).toBe('culture');
    expect(culture.verification.source).toBe('pack');
    expect(culture.sentences.map((s) => s.text)).toEqual([
      'mercado',
      'puesto',
      'regatear',
      'marchante',
      'pilón',
    ]);
    expect(culture.newItems).toHaveLength(5);
    expect(newTypes(culture.sentences)).toHaveLength(5);
    expect(culture.culture).toEqual(NOTE);
    expect(culture.provenance).toEqual({ asOf: NOTE.asOf, sources: NOTE.sources });
    expect(culture.title.en).toBe('At the market');
  });

  it('from A1 the plan leaves room for more', async () => {
    const plan = makePlan('es', 'culture', {
      level: 1.4,
      needsModel: false,
      seed: { cultureId: NOTE.id },
      constraints: { maxNewItems: 8 },
    });
    const culture = (await tutorFor(null, [], ES_LEXICON, packs).realise(
      plan,
      NOTHING,
      context,
    )) as VerifiedStoryContent;
    expect(culture.sentences).toHaveLength(7);
    expect(culture.newItems).toHaveLength(7);
  });

  it('with a model: only as many key terms as there is room for are asked for and presented', async () => {
    const model = new FakeModel().object(
      'text',
      text([
        ['El mercado es grande.', 'The market is big.'],
        ['Un puesto y un marchante.', 'A stall and a regular.'],
      ]),
    );
    const plan = makePlan('es', 'culture', {
      level: 1.4,
      seed: { cultureId: NOTE.id },
      constraints: { maxNewItems: 2 },
    });
    const culture = (await tutorFor(model, ['lex:es:el|det', 'lex:es:ser|verb', 'lex:es:grande|adj', 'lex:es:un|det', 'lex:es:y|conj'], ES_LEXICON, packs).realise(
      plan,
      NOTHING,
      makeContext('es'),
    )) as VerifiedStoryContent;
    const prompt = model.last('text')!.prompt;
    expect(prompt).toContain('mercado (market), puesto (stall).');
    expect(prompt).not.toContain('regatear');
    // Three of the note's terms turned up; two are presented as new, the third keeps its gloss.
    expect(culture.newItems).toHaveLength(2);
    expect(newTypes(culture.sentences)).toHaveLength(2);
    const third = words(culture.sentences).find((t) => t.surface === 'marchante')!;
    expect(third).toMatchObject({ isNew: false, gloss: 'regular customer / seller' });
  });
});

describe('a reading from the packs, with no model', () => {
  const readingPlan = (patch: Parameters<typeof makePlan>[2] = {}) =>
    makePlan('es', 'story', {
      level: 0.3,
      needsModel: false,
      newItemIds: ['lex:es:tener|verb', 'lex:es:comer|verb', 'lex:es:casa|noun'],
      ...patch,
      constraints: { maxNewItems: 5, lengthTokens: 14, ...patch.constraints },
    });

  it('two example sentences around the planned words, every unknown word glossed, five never-met at most', async () => {
    const reading = (await tutorFor(null).realise(
      readingPlan(),
      NOTHING,
      context,
    )) as VerifiedStoryContent;
    expect(reading.kind).toBe('story');
    expect(reading.verification.source).toBe('pack');
    expect(reading.sentences.length).toBeGreaterThanOrEqual(1);
    expect(reading.sentences.length).toBeLessThanOrEqual(2);
    // Each sentence is a pack example and shows a word it was chosen for.
    const examples = new Set(ES_LEXICON.flatMap((e) => (e.examples ?? []).map((x) => x.text)));
    const planned = ['lex:es:tener|verb', 'lex:es:comer|verb', 'lex:es:casa|noun'];
    for (const sentence of reading.sentences) {
      expect(examples.has(sentence.text)).toBe(true);
      expect(sentence.en.length).toBeGreaterThan(0);
      expect(sentence.tokens.some((t) => t.itemIds.some((id) => planned.includes(id)))).toBe(true);
    }
    const unknown = words(reading.sentences).filter((t) => !t.known);
    expect(unknown.every((t) => !!t.gloss)).toBe(true);
    expect(freshTypes('es', NOTHING, reading.sentences).length).toBeLessThanOrEqual(MICRO_MAX_FRESH);
    // What is listed as new is in the text, within the cap, planned words first.
    expect(reading.newItems.length).toBeGreaterThan(0);
    expect(reading.newItems.length).toBeLessThanOrEqual(5);
    expect(planned).toContain(reading.newItems[0]!.itemId);
    for (const item of reading.newItems)
      expect(words(reading.sentences).some((t) => t.itemIds.includes(item.itemId) && t.isNew)).toBe(true);
    // One question about what a sentence means, with whole meanings to choose from.
    expect(reading.questions).toHaveLength(1);
    const question = reading.questions[0]!;
    expect(question.options).toHaveLength(3);
    expect(question.options[question.answerIndex]!.text).toBe(reading.sentences[0]!.en);
    expect(new Set(question.options.map((o) => o.text)).size).toBe(3);
  });

  it('is the same reading for the same plan', async () => {
    const texts = async () =>
      ((await tutorFor(null).realise(readingPlan(), NOTHING, context)) as VerifiedStoryContent).sentences.map((s) => s.text);
    expect(await texts()).toEqual(await texts());
  });

  it('recycles words the learner is working on, and does not count them as new', async () => {
    const working = makeState('es', [
      makeItem('es', 'lex:es:pan|noun', { stage: 'learning' }),
      makeItem('es', 'lex:es:comer|verb', { stage: 'learning' }),
      makeItem('es', 'lex:es:yo|pron', { stage: 'learning' }),
    ]);
    const reading = (await tutorFor(null).realise(
      readingPlan({ newItemIds: [], reviewItemIds: ['lex:es:comer|verb', 'lex:es:pan|noun'], constraints: { maxNewItems: 0 } }),
      working,
      context,
    )) as VerifiedStoryContent;
    expect(reading.sentences.map((s) => s.text)).toContain('Yo como pan.');
    // Nothing is taken on as new: the review load said so (maxNewItems 0).
    expect(reading.newItems).toEqual([]);
    expect(words(reading.sentences).some((t) => t.isNew)).toBe(false);
    expect(words(reading.sentences).filter((t) => !t.known).every((t) => !!t.gloss)).toBe(true);
  });

  it('from A1 up it may run to three sentences', async () => {
    const reading = (await tutorFor(null, ['lex:es:el|det', 'lex:es:ser|verb', 'lex:es:un|det', 'lex:es:yo|pron', 'lex:es:grande|adj']).realise(
      readingPlan({ level: 1.3, constraints: { maxNewItems: 5, lengthTokens: 24 } }),
      NOTHING,
      makeContext('es'),
    )) as VerifiedStoryContent;
    expect(reading.sentences.length).toBe(3);
    expect(freshTypes('es', NOTHING, reading.sentences).length).toBeLessThanOrEqual(MICRO_MAX_FRESH);
  });

  it('leaves out a sentence with a word it cannot explain, and says so when nothing is left', async () => {
    // "zzyx" is in no pack: the only example for this word cannot be glossed.
    const lexicon: LexEntry[] = ES_LEXICON.map((entry) =>
      entry.id === 'lex:es:tener|verb'
        ? { ...entry, examples: [{ text: 'Tengo zzyx.', en: 'I have zzyx.', source: 'authored' as const }] }
        : entry,
    );
    const plan = readingPlan({ newItemIds: ['lex:es:tener|verb'] });
    await expect(tutorFor(null, [], lexicon).realise(plan, NOTHING, context)).rejects.toSatisfy(
      (error: unknown) => error instanceof TutorError && error.code === 'needs-model' && error.avoid,
    );
    // With another planned word that does have a usable sentence, that one is read instead.
    const reading = (await tutorFor(null, [], lexicon).realise(
      readingPlan({ newItemIds: ['lex:es:tener|verb', 'lex:es:casa|noun'] }),
      NOTHING,
      context,
    )) as VerifiedStoryContent;
    expect(reading.sentences.map((s) => s.text)).not.toContain('Tengo zzyx.');
    expect(reading.newItems.map((n) => n.itemId)).not.toContain('lex:es:tener|verb');
  });
});
