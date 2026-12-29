/** First meetings, earlier activities, grammar attribution, Arabic romanisation, typed failures, lens cancel. */
import { describe, expect, it } from 'vitest';
import type {
  FeedbackContent,
  FluencyContent,
  GenerateOptions,
  GrammarPoint,
  LearnerState,
  LensResult,
  LexEntry,
  ReviewContent,
  StoryContent,
  TaskContent,
  TutorModel,
} from '@/contracts';
import { explainError } from './grammar';
import { createTutor, isFirstMeeting, isTutorError, RECALL_KINDS } from './index';
import {
  FakeModel,
  fakeContent,
  fakeEngine,
  fakeTools,
  lexEntry,
  makeContext,
  makeError,
  makeItem,
  makePlan,
  makeState,
} from './testing/fakes';
import type { FakePacks, FakeToolsOptions } from './testing/fakes';
import { AR_LEXICON, ES_LEXICON, ES_PACKS, ES_SLANG, ES_TASK } from './testing/fixtures';

function setup(
  model: TutorModel | null = null,
  packs: FakePacks = ES_PACKS,
  tools: FakeToolsOptions = {},
  knownB = 0.9,
) {
  const lexicon: LexEntry[] = packs.lexicon ?? ES_LEXICON;
  return createTutor(
    {
      model,
      content: fakeContent({ ...packs, lexicon }),
      tools: fakeTools(lexicon, tools),
      engine: fakeEngine({ knownB }),
    },
    { now: () => 0 },
  );
}
const context = makeContext('es');
const review = async (
  tutor: ReturnType<typeof setup>,
  plan: Parameters<typeof makePlan>[2],
  state: LearnerState = makeState('es'),
) => (await tutor.realise(makePlan('es', 'review', plan), state, context)) as ReviewContent;

describe('first words: new items in a review plan', () => {
  const ids = ['lex:es:café|noun', 'lex:es:pan|noun', 'lex:es:querer|verb'];

  it('meets each word glossed in a sentence, then recalls it once, later, with a hint', async () => {
    const { prompts } = await review(setup(null, ES_PACKS, {}, -1), {
      newItemIds: ids,
      skills: ['reading', 'writing'],
    });
    expect(prompts).toHaveLength(6);
    for (const id of ids) {
      const [meet, recall, ...more] = prompts.filter((p) => p.itemId === id);
      expect(more).toEqual([]);
      if (!meet || !recall || !isFirstMeeting(meet)) throw new Error('no meeting');
      expect(meet.prompt).toBe('recognize');
      expect(meet.gapTokenIndex).toBeUndefined(); // nothing hidden
      expect(meet.sentence.tokens.find((t) => t.itemIds.includes(id))).toMatchObject({
        isNew: true,
      });
      expect(meet.sentence.tokens.find((t) => t.itemIds.includes(id))?.gloss).toBeTruthy();
      expect(meet.item.stage).toBe('introduced');
      expect(RECALL_KINDS.has(recall.prompt)).toBe(true);
      expect(isFirstMeeting(recall)).toBe(false);
      expect(recall.hint).toBeTruthy();
      expect(prompts.indexOf(recall)).toBeGreaterThan(prompts.indexOf(meet) + 1);
    }
    const coffee = prompts.find((p) => p.itemId === ids[0])!;
    expect(isFirstMeeting(coffee) && coffee.intro).toMatchObject({
      emoji: '☕',
      text: { text: 'café', en: 'coffee' },
    });
  });

  it('also meets them when the caller lists them as due too, and mixes in real reviews', async () => {
    const due = 'lex:es:casa|noun';
    const met = 'lex:es:agua|noun';
    const { prompts } = await review(
      setup(),
      { newItemIds: [...ids, met], reviewItemIds: [due, ...ids], skills: ['writing'] },
      makeState('es', [makeItem('es', due), makeItem('es', met)]),
    );
    expect(prompts.filter(isFirstMeeting).map((p) => p.itemId)).toEqual(ids);
    expect(prompts.filter((p) => p.itemId === due)).toHaveLength(1);
    expect(prompts.filter((p) => p.itemId === met)).toHaveLength(1); // already met: reviewed, not introduced
  });

  it('never asks the learner to produce rude slang, new or not', async () => {
    const tutor = setup(null, { ...ES_PACKS, slang: [{ ...ES_SLANG, offensiveness: 2 }] });
    const { prompts } = await review(tutor, { newItemIds: [ES_SLANG.id], skills: [] });
    expect(prompts).toHaveLength(2);
    expect(prompts.some((p) => RECALL_KINDS.has(p.prompt))).toBe(false);
  });
});

describe('building on an earlier activity', () => {
  const plan = { id: 'story-1', seed: { previousActivityId: 'story-1' } };
  const earlier = async () => {
    const tutor = setup();
    return {
      a: await tutor.annotate(
        'es',
        'Quiero un café con leche.',
        makeState('es'),
        'I want a coffee with milk.',
      ),
      b: await tutor.annotate('es', 'Yo estoy en casa.', makeState('es'), 'I am at home.'),
    };
  };

  it('retell and shadow use the content the caller hands over, in a fresh session', async () => {
    const { a, b } = await earlier();
    const previous: StoryContent = {
      kind: 'story',
      title: { text: 'x', en: 'x' },
      sentences: [a, b],
      questions: [],
      coverage: 1,
      newItems: [],
    };
    for (const kind of ['retell', 'shadow'] as const) {
      const content = (await setup().realise(
        makePlan('es', kind, { ...plan, id: `${kind}-1` }),
        makeState('es'),
        context,
        previous,
      )) as FluencyContent;
      expect(content.sentences.map((s) => s.text)).toEqual([a.text, b.text]);
    }
  });

  it('feedback takes the variety of the task it follows', async () => {
    const task = { kind: 'task', scenario: { ...ES_TASK, variety: 'pt' } } as TaskContent;
    const lexicon = [lexEntry('pt', 1, 'eu', 'pron', 'I')];
    const error = makeError('e1', { said: 'Eu sou cansado', corrected: 'Eu estou cansado' });
    const run = async (previous?: TaskContent) =>
      (await setup(null, { lexicon }).realise(
        makePlan('pt', 'feedback', { seed: { errorIds: ['e1'] } }),
        makeState('pt', [], [error]),
        makeContext('pt'),
        previous,
      )) as FeedbackContent;
    expect((await run(task)).items[0]!.retry.sentence.variety).toBe('pt');
    expect((await run()).items[0]!.retry.sentence.variety).toBe('br');
  });
});

describe('typed failures', () => {
  it('a speed read or shadow with too little known material names its kind and says to avoid it', async () => {
    for (const kind of ['speedread', 'shadow', 'retell'] as const) {
      const error = await setup(null, ES_PACKS, {}, -1)
        .realise(makePlan('es', kind), makeState('es'), context)
        .catch((e: unknown) => e);
      if (!isTutorError(error)) throw new Error('not a TutorError');
      expect(error).toMatchObject({ code: 'not-enough-material', kind, avoid: true });
    }
  });
});

describe('grammar points on errors', () => {
  const articles: GrammarPoint = {
    id: 'gram:fr:indefinite-articles',
    title: 'Indefinite articles',
    cefr: 'A1',
    summary: 'Un and une.',
    explanation: '',
    examples: [],
    commonErrors: [],
    prerequisites: [],
    cues: ['un', 'une'],
    drills: [],
  };
  const lexicon = [lexEntry('fr', 1, 'un', 'det', 'a', { forms: ['une'] })];
  const point = async (patch: Parameters<typeof makeError>[1]) => {
    const fb = (await setup(null, { grammar: [articles], lexicon }).realise(
      makePlan('fr', 'feedback', { seed: { errorIds: ['e'] } }),
      makeState('fr', [], [makeError('e', { itemId: undefined, ...patch })]),
      makeContext('fr'),
    )) as FeedbackContent;
    return fb.items[0]!.grammar?.id;
  };
  const polite = { said: 'Je veux un café', corrected: 'Je voudrais un café' };

  it('attaches one only for a grammatical error whose corrected words match its cues', async () => {
    expect(await point({ ...polite, category: 'register' })).toBeUndefined();
    expect(await point({ ...polite, category: 'grammar' })).toBeUndefined(); // "un" was right all along
    expect(
      await point({
        said: 'Je veux un table',
        corrected: 'Je veux une table',
        category: 'agreement',
      }),
    ).toBe(articles.id);
    expect(
      await point({
        said: 'Je veux un table',
        corrected: 'Je veux une table',
        category: 'spelling',
      }),
    ).toBeUndefined();
    // The cue sits between two corrected words, but is not one of them.
    expect(
      await point({
        said: 'Je veut un grande café',
        corrected: 'Je veux un grand café',
        category: 'grammar',
      }),
    ).toBeUndefined();
    // Filed under the point earlier, but not about it.
    expect(await point({ ...polite, category: 'register', itemId: articles.id })).toBeUndefined();
  });

  describe('a cue is not enough: the slip has to be one the point is about', () => {
    // As authored in content/fr/grammar.json.
    const modals: GrammarPoint = {
      id: 'gram:fr:vouloir-pouvoir-devoir',
      title: 'Want, can, must: vouloir, pouvoir, devoir',
      cefr: 'A1',
      summary: 'These three irregular verbs are followed directly by an infinitive: vouloir (to want), pouvoir (can, be able to, be allowed to) and devoir (must, have to).',
      explanation: '',
      examples: [],
      commonErrors: [
        { wrong: 'Je veux un café. (to a waiter)', right: 'Je voudrais un café.', note: 'Je veux sounds like a demand; je voudrais is the polite form.' },
        { wrong: 'Je dois à partir.', right: 'Je dois partir.', note: 'The infinitive follows directly, with no preposition.' },
        { wrong: 'ils voulent', right: 'ils veulent', note: 'The stem changes in the ils form: veulent, peuvent, doivent.' },
      ],
      prerequisites: [],
      cues: ['veux', 'veut', 'peux', 'peut', 'dois', 'doit', 'voudrais', 'pourriez'],
      drills: [],
    };
    const explain = (said: string, corrected: string, category: 'grammar' | 'register' = 'grammar') =>
      explainError('fr', [articles, modals], { said, corrected, category }, changedOf(said, corrected));
    // The words of the corrected sentence that the learner did not say, as character ranges.
    const changedOf = (said: string, corrected: string) => {
      const before = new Set(said.toLowerCase().split(/\s+/));
      const ranges: Array<{ start: number; end: number }> = [];
      for (const match of corrected.matchAll(/\S+/g))
        if (!before.has(match[0].toLowerCase())) ranges.push({ start: match.index, end: match.index + match[0].length });
      return ranges;
    };

    it('"Je vouloir" is a conjugation slip: the note about infinitives is not attached', () => {
      // "veux" is a cue of the point, and it is the corrected word. That used to be enough.
      expect(explain('Je vouloir un café', 'Je veux un café')).toBeUndefined();
      expect(explain('Tu pouvoir venir ?', 'Tu peux venir ?')).toBeUndefined();
    });

    it('the same change as a listed error is that error, whatever the other words are', () => {
      // Listed: "Je dois à partir." → "Je dois partir." Here with another verb and another infinitive.
      expect(explain('Je peux à venir demain', 'Je peux venir demain')).toEqual({
        point: modals,
        note: 'The infinitive follows directly, with no preposition.',
      });
      // … but only where the point's cues are: the same deleted word elsewhere is another matter.
      expect(explain('Je vais à manger', 'Je vais manger')).toBeUndefined();
    });

    it('a listed error itself is recognised, bracketed remarks aside, with its own note', () => {
      expect(explain('Je veux un café.', 'Je voudrais un café.')).toEqual({
        point: modals,
        note: 'Je veux sounds like a demand; je voudrais is the polite form.',
      });
      expect(explain('ils voulent partir', 'ils veulent partir')?.note).toBe('The stem changes in the ils form: veulent, peuvent, doivent.');
      // The same sentences as a register error carry no grammar point at all.
      expect(explain('Je veux un café.', 'Je voudrais un café.', 'register')).toBeUndefined();
    });

    it('the wrong one of the point’s own forms fits, with the point’s summary as the note', () => {
      expect(explain('Il veux partir', 'Il veut partir')).toEqual({ point: modals });
      expect(explain('Je veux un table', 'Je veux une table')).toEqual({ point: articles });
    });

    it('the debrief then gives a neutral note rather than a wrong one', async () => {
      const task = { kind: 'task', scenario: ES_TASK, opening: { text: 'Bonjour.', en: '', tokens: [] }, systemPrompt: '', maxTurns: 4 } as TaskContent;
      const model = new FakeModel().object('debrief_analysis', {
        errors: [{ said: 'Je vouloir un café', corrected: 'Je veux un café', category: 'grammar', note: 'Vouloir is followed by an infinitive.' }],
        went_well: '',
        quote: '',
      });
      const d = await setup(model, { grammar: [articles, modals], lexicon }).debrief({
        task,
        history: [{ role: 'user', content: 'Je vouloir un café' }],
        state: makeState('fr'),
        context: makeContext('fr'),
      });
      expect(d.errors).toHaveLength(1);
      expect(d.errors[0]!.itemId).toBeUndefined();
      expect(d.errors[0]!.note).not.toMatch(/infinitive/i);
      expect(d.errors[0]!.corrected).toBe('Je veux un café');
    });
  });

  it('the debrief follows the same rule', async () => {
    const task = {
      kind: 'task',
      scenario: ES_TASK,
      opening: { text: 'Bonjour.', en: '', tokens: [] },
      systemPrompt: '',
      maxTurns: 4,
    } as TaskContent;
    const model = new FakeModel().object('debrief_analysis', {
      errors: [{ ...polite, category: 'register', note: 'Voudrais is more polite.' }],
      went_well: '',
      quote: '',
    });
    const d = await setup(model, { grammar: [articles], lexicon }).debrief({
      task,
      history: [{ role: 'user', content: polite.said }],
      state: makeState('fr'),
      context: makeContext('fr'),
    });
    expect(d.errors[0]).toMatchObject({ category: 'register', note: 'Voudrais is more polite.' });
    expect(d.errors[0]!.itemId).toBeUndefined();
  });
});

describe('Arabic romanisation comes from the language tools or not at all', () => {
  const lexicon = [
    ...AR_LEXICON,
    lexEntry('ar', 5, 'كَتَبَ', 'verb', 'to write', { rom: 'kataba', forms: ['الكتب'] }),
  ];

  it('never lends a word the reading of its lemma', async () => {
    const s = await setup(null, { lexicon }).annotate('ar', 'الكتب في البيت', makeState('ar'));
    expect(s.rom).toBeUndefined();
    expect(s.tokens.every((t) => t.rom === undefined)).toBe(true);
    const known = await setup(null, { lexicon }, { romanize: () => 'al-kutub' }).annotate(
      'ar',
      'الكتب',
      makeState('ar'),
    );
    expect(known.rom).toBe('al-kutub');
  });

  it('does not use, or ask for, a model’s reading', async () => {
    const model = new FakeModel({ vision: true }).object('lens_text', {
      lines: [{ text: 'الكتب في البيت', en: 'The books are in the house', rom: 'al-kataba' }],
    });
    const result: LensResult = await setup(model, { lexicon }).lens({
      mode: 'text',
      imageDataUrl: 'data:image/png;base64,AA',
      lang: 'ar',
      state: makeState('ar'),
    });
    expect(result.lines![0]!.rom).toBeUndefined();
    expect(model.calls[0]!.prompt).not.toContain('Latin letters');
  });
});

describe('cancelling a lens capture', () => {
  it('passes the signal to the model and rejects as aborted', async () => {
    for (const mode of ['text', 'object'] as const) {
      const controller = new AbortController();
      let seen: AbortSignal | undefined;
      const model = new FakeModel({ vision: true }).object(`lens_${mode}`, (o: GenerateOptions) => {
        seen = o.signal;
        controller.abort();
        const object = {
          name: 'café',
          with_article: 'el café',
          en: 'coffee',
          example: '',
          example_en: '',
          confidence: 1,
          others: [],
        };
        return mode === 'text' ? { lines: [] } : object;
      });
      const input = {
        mode,
        imageDataUrl: 'data:image/png;base64,AA',
        lang: 'es' as const,
        state: makeState('es'),
      };
      await expect(
        setup(model).lens({ ...input, signal: controller.signal }),
      ).rejects.toMatchObject({ code: 'aborted' });
      expect(seen).toBe(controller.signal);
      await expect(
        setup(model).lens({ ...input, signal: controller.signal }),
      ).rejects.toMatchObject({ code: 'aborted' });
      expect(model.calls).toHaveLength(1); // cancelled before asking
    }
  });
});
