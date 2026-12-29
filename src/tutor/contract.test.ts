/**
 * Behaviour tied to specific contract points: error items that exist only as snapshots,
 * per-item romanisation fading, variety labels, French typography in drills, and the
 * production measures on a debrief.
 */
import { describe, expect, it } from 'vitest';
import type {
  FeedbackContent,
  GrammarPoint,
  LexEntry,
  ReviewContent,
  StoryContent,
  TaskContent,
  TutorModel,
} from '@/contracts';
import { createTutor, RECALL_KINDS } from './index';
import type { TutorOptions } from './index';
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
import type { FakePacks } from './testing/fakes';
import { AR_LEXICON, ES_LEXICON, ES_PACKS, ES_TASK, HI_LEXICON } from './testing/fixtures';

function setup(
  model: TutorModel | null,
  packs: FakePacks = ES_PACKS,
  lexicon: LexEntry[] = packs.lexicon ?? ES_LEXICON,
  options: TutorOptions = {},
) {
  return createTutor(
    {
      model,
      content: fakeContent({ ...packs, lexicon }),
      tools: fakeTools(lexicon),
      engine: fakeEngine({ knownB: 0.9 }),
    },
    { now: () => 0, ...options },
  );
}

describe('items that exist only in the learner’s state (snapshots)', () => {
  const errorItem = makeItem('es', 'chunk:es:err-1x9k2', {
    source: 'error',
    encounters: 0,
    recalls: 0,
    snapshot: {
      text: '¿Cuánto cuesta el café?',
      en: 'Compare your version with the corrected one and notice what changed.',
    },
  });
  const logged = makeError('ev1', {
    said: 'Cuánto es costar el café?',
    corrected: '¿Cuánto cuesta el café?',
    itemId: 'chunk:es:err-1x9k2',
    category: 'grammar',
  });

  it('reviews an error the engine turned into an item, from its snapshot — as recall, cued by what was said', async () => {
    const plan = makePlan('es', 'review', {
      reviewItemIds: [
        'chunk:es:err-1x9k2',
        'lex:es:café|noun',
        'lex:es:pan|noun',
        'lex:es:agua|noun',
      ],
      skills: ['writing', 'reading'],
    });
    const state = makeState(
      'es',
      [errorItem, ...plan.reviewItemIds.slice(1).map((id) => makeItem('es', id))],
      [logged],
    );
    const review = (await setup(null).realise(plan, state, makeContext('es'))) as ReviewContent;
    const p = review.prompts.find((x) => x.itemId === 'chunk:es:err-1x9k2')!;
    expect(p).toBeDefined();
    expect(RECALL_KINDS.has(p.prompt)).toBe(true); // never "recognise your own corrected sentence", even on first exposure
    expect(p.prompt).toBe('produce');
    expect(p.answers).toEqual(['¿Cuánto cuesta el café?']);
    expect(p.cue).toBe('Say it again, corrected: “Cuánto es costar el café?”');
    expect(p.cue).not.toContain('cuesta'); // the cue never contains the answer
    expect(p.item).toEqual({ itemId: 'chunk:es:err-1x9k2', kind: 'chunk', stage: 'learning' });
    expect(p.sentence.tokens.find((t) => t.surface === 'café')).toMatchObject({
      gloss: 'coffee',
      itemIds: ['lex:es:café|noun'],
    });
    expect(p.sentence.en).toBe(''); // the engine's snapshot stores the note there; it is not a translation
  });

  it('falls back to the snapshot’s note when the original error is no longer in state', async () => {
    const plan = makePlan('es', 'review', {
      reviewItemIds: ['chunk:es:err-1x9k2'],
      skills: ['speaking'],
    });
    const review = (await setup(null).realise(
      plan,
      makeState('es', [errorItem]),
      makeContext('es'),
    )) as ReviewContent;
    expect(review.prompts[0]).toMatchObject({
      prompt: 'speak',
      cue: 'Compare your version with the corrected one and notice what changed.',
      answers: ['¿Cuánto cuesta el café?'],
    });
  });

  it('reviews a captured phrase that is in no pack, with its meaning', async () => {
    const captured = makeItem('es', 'chunk:es:menu-del-dia', {
      source: 'lens-text',
      encounters: 4,
      snapshot: { text: 'menú del día', en: 'set menu of the day' },
    });
    const review = (await setup(null).realise(
      makePlan('es', 'review', { reviewItemIds: [captured.itemId], skills: ['writing'] }),
      makeState('es', [captured]),
      makeContext('es'),
    )) as ReviewContent;
    expect(review.prompts[0]).toMatchObject({
      prompt: 'produce',
      cue: 'set menu of the day',
      answers: ['menú del día'],
    });
  });

  it('feedback works on an error whose item is a synthetic one', async () => {
    const state = makeState('es', [errorItem], [logged]);
    const fb = (await setup(null).realise(
      makePlan('es', 'feedback', { seed: { errorIds: ['ev1'] } }),
      state,
      makeContext('es'),
    )) as FeedbackContent;
    expect(fb.items[0]!.move).toBe('model'); // only ever seen as this error
    expect(fb.items[0]!.retry.itemId).toBe('chunk:es:err-1x9k2');
    expect(fb.items[0]!.retry.item.kind).toBe('chunk');
  });

  it('feedback retries in the mode the error was made in', async () => {
    const spoken = { ...logged, id: 'ev2', skill: 'speaking' as const, repaired: 1 };
    const typed = { ...logged, id: 'ev3', skill: 'writing' as const, repaired: 1 };
    const state = makeState('es', [errorItem], [spoken, typed]);
    const fb = (await setup(null).realise(
      makePlan('es', 'feedback', {
        seed: { errorIds: ['ev2', 'ev3'] },
        skills: ['speaking', 'writing'],
      }),
      state,
      makeContext('es'),
    )) as FeedbackContent;
    expect(fb.items.map((i) => i.retry.prompt)).toEqual(['speak', 'produce']);
    const noMic = (await setup(null).realise(
      makePlan('es', 'feedback', { seed: { errorIds: ['ev2'] }, skills: ['writing'] }),
      state,
      makeContext('es'),
    )) as FeedbackContent;
    expect(noMic.items[0]!.retry.prompt).toBe('produce');
  });
});

describe('French typography and elision in drills', () => {
  const NBSP = '\u00A0';
  const lexicon = [
    lexEntry('fr', 1, 'être', 'verb', 'to be', { forms: ["c'est", 'est'] }),
    lexEntry('fr', 2, 'ami', 'noun', 'friend', { forms: ['amie', "l'amie"] }),
    lexEntry('fr', 3, 'de', 'prep', 'of'),
    lexEntry('fr', 4, 'tu', 'pron', 'you'),
    lexEntry('fr', 5, 'aller', 'verb', 'to go', { forms: ['vas', 'va'] }),
    lexEntry('fr', 6, 'bien', 'adv', 'well'),
  ];
  const point: GrammarPoint = {
    id: 'gram:fr:elision',
    title: 'Elision',
    cefr: 'A1',
    summary: 'Le and la become l’ before a vowel sound.',
    explanation: 'Write **l’** before a vowel.',
    examples: [
      { text: "C'est l'amie de Paul.", en: "She is Paul's friend." },
      { text: `Tu vas bien${NBSP}?`, en: 'Are you well?' },
      { text: "L'ami va bien.", en: 'The friend is well.' },
    ],
    commonErrors: [],
    prerequisites: [],
    cues: ["l'"],
    drills: [
      { text: `C'est ____amie de Paul${NBSP}!`, answer: "l'", en: "She is Paul's friend!" },
      { text: `Tu ____ bien${NBSP}?`, answer: 'vas', en: 'Are you well?' },
    ],
  };
  const tutor = setup(null, { grammar: [point], lexicon }, lexicon);
  const plan = makePlan('fr', 'review', { reviewItemIds: [point.id], skills: ['writing'] });

  it('hides exactly the elided answer and leaves the word it attaches to visible', async () => {
    const review = (await tutor.realise(
      plan,
      makeState('fr', [makeItem('fr', point.id, { encounters: 4, lapses: 0 })]),
      makeContext('fr'),
    )) as ReviewContent;
    const p = review.prompts[0]!;
    expect(p.prompt).toBe('cloze');
    expect(p.sentence.text).toBe(`C'est l'amie de Paul${NBSP}!`); // authored text untouched, no-break space included
    expect(p.sentence.tokens[p.gapTokenIndex!]!.surface).toBe("l'");
    expect(p.sentence.tokens[p.gapTokenIndex! + 1]!.surface).toBe('amie');
    expect(p.answers).toEqual(["l'"]);
    expect(p.sentence.tokens.map((t) => t.surface).join('')).toBe(p.sentence.text); // nothing lost by the split
  });

  it('keeps the no-break space before ? in an ordinary drill', async () => {
    const review = (await tutor.realise(
      plan,
      makeState('fr', [makeItem('fr', point.id, { encounters: 5, lapses: 0 })]),
      makeContext('fr'),
    )) as ReviewContent;
    const p = review.prompts[0]!;
    expect(p.sentence.text).toBe(`Tu vas bien${NBSP}?`);
    expect(p.sentence.tokens[p.gapTokenIndex!]!.surface).toBe('vas');
  });

  it('does not "tidy" the no-break space out of generated French either', async () => {
    const model = new FakeModel().object('text', {
      title: 'Paul',
      title_en: 'Paul',
      lines: [
        { text: `Tu  vas bien${NBSP}?\n`, en: 'Are you well?' },
        { text: "C'est l'amie de Paul.", en: "She is Paul's friend." },
      ],
    });
    const story = (await setup(model, { lexicon }, lexicon).realise(
      makePlan('fr', 'story'),
      makeState('fr'),
      makeContext('fr'),
    )) as StoryContent;
    expect(story.sentences[0]!.text).toBe(`Tu vas bien${NBSP}?`); // doubled ordinary space collapsed, NBSP kept
  });
});

describe('per-item romanisation fading (rule 10)', () => {
  const tracked = [
    makeItem('hi', 'lex:hi:चाय|noun', { encounters: 6, stage: 'learning' }),
    makeItem('hi', 'lex:hi:मैं|pron', { encounters: 14, stage: 'known' }),
    makeItem('hi', 'lex:hi:होना|verb', { encounters: 1, stage: 'introduced' }),
  ];
  const fade = async (tutor: ReturnType<typeof setup>) => {
    const s = await tutor.annotate('hi', 'मैं चाय पीता हूँ।', makeState('hi', tracked));
    return Object.fromEntries(
      s.tokens.filter((t) => t.isWord).map((t) => [t.surface, t.romanization]),
    );
  };

  it('stamps tracked items individually and leaves the rest to the plan’s setting', async () => {
    expect(await fade(setup(null, {}, HI_LEXICON))).toEqual({
      मैं: 'off',
      चाय: 'on-tap',
      पीता: undefined,
      हूँ: 'shown',
    });
  });

  it('a plan-wide "shown" (early beginner, or always-show) wins over fading', async () => {
    const model = new FakeModel().object('text', {
      title: 'चाय',
      title_en: 'Tea',
      lines: [{ text: 'मैं चाय पीता हूँ।', rom: 'main chai pita hun', en: 'I drink tea.' }],
    });
    const tutor = createTutor({
      model,
      content: fakeContent({ lexicon: HI_LEXICON }),
      tools: fakeTools(HI_LEXICON),
      engine: fakeEngine({ knownB: 9 }),
    });
    const shown = (await tutor.realise(
      makePlan('hi', 'story', { constraints: { romanization: 'shown' } }),
      makeState('hi', tracked),
      makeContext('hi'),
    )) as StoryContent;
    expect(shown.sentences[0]!.tokens.filter((t) => t.isWord).map((t) => t.romanization)).toEqual([
      'shown',
      'shown',
      'shown',
      'shown',
    ]);

    model.object('text', {
      title: 'चाय',
      title_en: 'Tea',
      lines: [{ text: 'मैं चाय पीता हूँ।', rom: 'main chai pita hun', en: 'I drink tea.' }],
    });
    const onTap = (await tutor.realise(
      makePlan('hi', 'story', {
        id: 'p2',
        constraints: { romanization: 'on-tap' },
        newItemIds: ['lex:hi:पीना|verb'],
      }),
      makeState('hi', tracked),
      makeContext('hi'),
    )) as StoryContent;
    // the plan's new word is shown; tracked words fade on their own schedule
    expect(onTap.sentences[0]!.tokens.filter((t) => t.isWord).map((t) => t.romanization)).toEqual([
      'off',
      'on-tap',
      'shown',
      'shown',
    ]);
  });

  it('lets the app bind accessibility preferences, and never stamps Latin-script languages', async () => {
    expect(
      await fade(setup(null, {}, HI_LEXICON, { romanizationFor: () => 'shown' })),
    ).toMatchObject({ मैं: 'shown', चाय: 'shown' });
    const es = await setup(null).annotate(
      'es',
      'Quiero un café.',
      makeState('es', [makeItem('es', 'lex:es:café|noun')]),
    );
    expect(es.tokens.every((t) => t.romanization === undefined)).toBe(true);
  });
});

describe('variety labels on sentences', () => {
  const TEXT_AR = {
    title: 'بيت',
    title_en: 'A house',
    lines: [{ text: 'هذا بيت كبير.', rom: 'hadha bayt kabir', en: 'This is a big house.' }],
  };

  it('Arabic: reading texts are MSA, conversation is Egyptian', async () => {
    const story = (await setup(new FakeModel().object('text', TEXT_AR), {}, AR_LEXICON).realise(
      makePlan('ar', 'story'),
      makeState('ar'),
      makeContext('ar'),
    )) as StoryContent;
    expect(story.sentences[0]!.variety).toBe('msa');

    const arTask = { ...ES_TASK, id: 'task:ar:order-tea' };
    const lexicon = [lexEntry('ar', 1, 'أهلا', 'intj', 'hello')];
    const model = new FakeModel()
      .object('task_opening', { text: 'أهلا', rom: 'ahlan', en: 'Hello' })
      .stream('أهلا\n###\ndone: none');
    const tutor = createTutor({
      model,
      content: fakeContent({ tasks: [arTask], lexicon }),
      tools: fakeTools(lexicon),
      engine: fakeEngine({ knownB: 9 }),
    });
    const task = (await tutor.realise(
      makePlan('ar', 'task', { seed: { taskId: arTask.id } }),
      makeState('ar'),
      makeContext('ar'),
    )) as TaskContent;
    expect(task.opening.variety).toBe('egy');
    const turn = await tutor.taskTurn({
      task,
      history: [],
      learnerSaid: 'أهلا',
      state: makeState('ar'),
      context: makeContext('ar'),
    });
    expect(turn.reply.variety).toBe('egy');
  });

  it('Portuguese: Brazilian by default, European when the content says so', async () => {
    const lexicon = [
      lexEntry('pt', 1, 'olá', 'intj', 'hello'),
      lexEntry('pt', 2, 'bom', 'adj', 'good', { forms: ['boa'] }),
      lexEntry('pt', 3, 'dia', 'noun', 'day'),
    ];
    const story = (await setup(
      new FakeModel().object('text', {
        title: 'Olá',
        title_en: 'Hello',
        lines: [{ text: 'Olá, bom dia.', en: 'Hello, good morning.' }],
      }),
      { lexicon },
      lexicon,
    ).realise(makePlan('pt', 'story'), makeState('pt'), makeContext('pt'))) as StoryContent;
    expect(story.sentences[0]!.variety).toBe('br');

    const lisbon = { ...ES_TASK, id: 'task:pt:pastel-de-nata', variety: 'pt' };
    const model = new FakeModel().object('task_opening', {
      text: 'Olá, bom dia.',
      en: 'Hello, good morning.',
    });
    const task = (await setup(model, { tasks: [lisbon], lexicon }, lexicon).realise(
      makePlan('pt', 'task', { seed: { taskId: lisbon.id } }),
      makeState('pt'),
      makeContext('pt'),
    )) as TaskContent;
    expect(task.opening.variety).toBe('pt');
    expect(task.systemPrompt).toContain('European Portuguese');
    expect(model.last('task_opening')!.prompt).toContain('European Portuguese');
  });

  it('other languages carry no variety label', async () => {
    const s = await setup(null).annotate('es', 'Quiero un café.', makeState('es'));
    expect(s.variety).toBeUndefined();
  });
});

describe('debrief carries what the engine needs', () => {
  it('always returns production measures, and tags each error with the skill it was made in', async () => {
    const model = new FakeModel()
      .object('task_opening', { text: 'Hola. ¿Qué quiere?', en: 'Hello. What would you like?' })
      .object('debrief_analysis', {
        errors: [
          { said: 'Yo soy cansado', corrected: 'Yo estoy cansado', category: 'grammar', note: 'x' },
        ],
        went_well: '',
        quote: '',
      });
    const tutor = setup(model);
    const state = makeState('es');
    const context = makeContext('es');
    const task = (await tutor.realise(
      makePlan('es', 'task', { seed: { taskId: ES_TASK.id } }),
      state,
      context,
    )) as TaskContent;
    const history = [
      { role: 'assistant' as const, content: task.opening.text },
      { role: 'user' as const, content: 'Yo soy cansado hoy.' },
    ];
    const typed = await tutor.debrief({ task, history, state, context });
    expect(typed.measures).toEqual({
      tokens: 4,
      lexicalDiversity: 2,
      lexicalSophistication: 1,
      errorsPer100: 25,
    });
    expect(typed.errors[0]).toMatchObject({ skill: 'writing', itemId: 'gram:es:ser-vs-estar' });

    model.object('debrief_analysis', {
      errors: [
        { said: 'Yo soy cansado', corrected: 'Yo estoy cansado', category: 'grammar', note: 'x' },
      ],
      went_well: '',
      quote: '',
    });
    const spoken = await tutor.debrief({
      task,
      history,
      state,
      context,
      spoken: true,
      timing: { durationMs: 4000, pauseRatio: 0.25 },
    });
    expect(spoken.errors[0]!.skill).toBe('speaking');
    expect(spoken.measures).toMatchObject({ wordsPerMinute: 60, pauseRatio: 0.25 });
  });
});
