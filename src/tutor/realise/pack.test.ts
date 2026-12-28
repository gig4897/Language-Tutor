/** Activities that run from the packs alone: review, script, perception, checkpoint, fluency, feedback. */
import { describe, expect, it } from 'vitest';
import type {
  CheckpointContent,
  FeedbackContent,
  FluencyContent,
  LearnerState,
  ReviewContent,
  ScriptContent,
  TutorModel,
} from '@/contracts';
import { createTutor, MAX_RECOGNITION_SHARE, PERCEPTION_VOICES, RECALL_KINDS } from '../index';
import type { VoicedPerceptionContent } from '../index';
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
} from '../testing/fakes';
import type { FakePacks } from '../testing/fakes';
import { ES_LEXICON, ES_PACKS, ES_SLANG, HI_LEXICON, HI_SCRIPT } from '../testing/fixtures';

function setup(
  model: TutorModel | null = null,
  packs: FakePacks = ES_PACKS,
  lexicon = packs.lexicon ?? ES_LEXICON,
) {
  return createTutor(
    {
      model,
      content: fakeContent({ ...packs, lexicon }),
      tools: fakeTools(lexicon),
      engine: fakeEngine({ knownB: 0.9 }),
    },
    { now: () => 0 },
  );
}
const context = makeContext('es');
const seen = (ids: string[], encounters = 5): LearnerState =>
  makeState(
    'es',
    ids.map((id) => makeItem('es', id, { encounters })),
  );
const LEX_IDS = [
  'querer|verb',
  'café|noun',
  'casa|noun',
  'comer|verb',
  'pan|noun',
  'agua|noun',
  'amigo|noun',
  'hablar|verb',
  'estar|verb',
  'tener|verb',
].map((s) => `lex:es:${s}`);

describe('review (no model needed)', () => {
  it('embeds each item in a pack sentence and hides exactly the item’s token', async () => {
    const plan = makePlan('es', 'review', {
      reviewItemIds: ['lex:es:querer|verb'],
      skills: ['writing'],
    });
    const review = (await setup().realise(
      plan,
      seen(plan.reviewItemIds),
      context,
    )) as ReviewContent;
    const p = review.prompts[0]!;
    expect(p.prompt).toBe('cloze');
    expect(p.sentence.text).toBe('Quiero un café con leche.');
    expect(p.sentence.tokens[p.gapTokenIndex!]!.surface).toBe('Quiero');
    expect(p.answers).toEqual(['Quiero', 'querer']); // the form as used, then the lemma
    expect(p.item).toEqual({ itemId: 'lex:es:querer|verb', kind: 'lex', stage: 'learning' });
    expect(p.skill).toBe('writing');
  });

  it('keeps at least 70% of prompts recall-type across many plans and skill mixes', async () => {
    const all = [
      ...LEX_IDS,
      'gram:es:ser-vs-estar',
      'chunk:es:buenos-dias',
      'chunk:es:muchas-gracias',
      ES_SLANG.id,
    ];
    for (const skills of [
      ['writing'],
      ['reading', 'listening', 'speaking', 'writing'],
      ['listening', 'reading'],
    ] as const) {
      for (let n = 1; n <= all.length; n++) {
        const plan = makePlan('es', 'review', {
          id: `mix-${n}-${skills.length}`,
          reviewItemIds: all.slice(0, n),
          skills: [...skills],
        });
        // Half the items are brand new (first exposures), which is when recognition is tempting.
        const state = makeState(
          'es',
          plan.reviewItemIds.map((id, i) =>
            makeItem('es', id, { encounters: i % 2 === 0 ? 0 : 6 }),
          ),
        );
        const review = (await setup().realise(plan, state, context)) as ReviewContent;
        const recall = review.prompts.filter((p) => RECALL_KINDS.has(p.prompt)).length;
        expect(review.prompts).toHaveLength(n);
        expect(recall / review.prompts.length).toBeGreaterThanOrEqual(1 - MAX_RECOGNITION_SHARE);
      }
    }
  });

  it('never uses recognition after an item’s second exposure (no word banks at all)', async () => {
    const plan = makePlan('es', 'review', {
      reviewItemIds: LEX_IDS,
      skills: ['reading', 'writing'],
    });
    const state = makeState(
      'es',
      LEX_IDS.map((id, i) => makeItem('es', id, { encounters: i < 3 ? 1 : 4 })),
    );
    const review = (await setup().realise(plan, state, context)) as ReviewContent;
    for (const p of review.prompts) {
      if (p.prompt === 'recognize') expect(state.items.get(p.itemId)!.encounters).toBeLessThan(2);
      expect(p).not.toHaveProperty('options');
    }
    expect(review.prompts.some((p) => p.prompt === 'recognize')).toBe(true);
    // Recognition prompts are answered with the meaning; recall prompts with the form.
    const recog = review.prompts.find((p) => p.prompt === 'recognize')!;
    expect(recog.gapTokenIndex).toBeUndefined();
    expect(ES_LEXICON.find((e) => e.id === recog.itemId)!.glosses).toEqual(recog.answers);
  });

  it('only asks for speech or listening when the plan allows those skills', async () => {
    const typed = (await setup().realise(
      makePlan('es', 'review', { reviewItemIds: LEX_IDS, skills: ['writing', 'reading'] }),
      seen(LEX_IDS),
      context,
    )) as ReviewContent;
    expect(typed.prompts.some((p) => p.prompt === 'speak' || p.prompt === 'listen')).toBe(false);
    const spoken = (await setup().realise(
      makePlan('es', 'review', {
        reviewItemIds: LEX_IDS,
        skills: ['speaking', 'listening', 'writing'],
      }),
      seen(LEX_IDS),
      context,
    )) as ReviewContent;
    expect(spoken.prompts.some((p) => p.prompt === 'speak')).toBe(true);
    expect(spoken.prompts.find((p) => p.prompt === 'speak')!.skill).toBe('speaking');
    expect(
      spoken.prompts
        .filter((p) => p.prompt === 'produce' || p.prompt === 'speak')
        .every((p) => !!p.cue),
    ).toBe(true);
  });

  it('turns a grammar drill into a cloze on the drilled form, and interleaves item kinds', async () => {
    const ids = [
      'gram:es:ser-vs-estar',
      'lex:es:café|noun',
      'chunk:es:buenos-dias',
      'lex:es:pan|noun',
    ];
    const review = (await setup().realise(
      makePlan('es', 'review', { reviewItemIds: ids, skills: ['writing'] }),
      seen(ids, 4),
      context,
    )) as ReviewContent;
    const gram = review.prompts.find((p) => p.itemId === 'gram:es:ser-vs-estar')!;
    expect(gram.prompt).toBe('cloze');
    expect(gram.sentence.text).toBe('Yo estoy cansado hoy.');
    expect(gram.sentence.tokens[gram.gapTokenIndex!]).toMatchObject({ surface: 'estoy' });
    expect(gram.sentence.tokens[gram.gapTokenIndex!]!.itemIds[0]).toBe('gram:es:ser-vs-estar');
    expect(gram.answers).toEqual(['estoy']);
    expect(gram.item.kind).toBe('gram');
    const chunk = review.prompts.find((p) => p.itemId === 'chunk:es:buenos-dias')!;
    expect(chunk).toMatchObject({
      prompt: 'produce',
      cue: 'Good morning.',
      answers: ['Buenos días.'],
    });
    const kinds = review.prompts.map((p) => p.item.kind);
    expect(kinds.some((k, i) => i > 0 && k !== kinds[i - 1])).toBe(true);
  });

  it('teaches rude slang for understanding only', async () => {
    const rude = { ...ES_SLANG, offensiveness: 2 as const };
    const ids = [ES_SLANG.id, ...LEX_IDS.slice(0, 5)];
    const review = (await setup(null, { ...ES_PACKS, slang: [rude] }).realise(
      makePlan('es', 'review', { reviewItemIds: ids }),
      seen(ids),
      context,
    )) as ReviewContent;
    const slang = review.prompts.find((p) => p.itemId === ES_SLANG.id)!;
    expect(RECALL_KINDS.has(slang.prompt)).toBe(false);
    expect(slang.answers).toEqual(['how cool, awesome']);
  });

  it('with a model: asks for a carrier sentence only for words without one, and checks it', async () => {
    const lexicon = [
      ...ES_LEXICON,
      lexEntry('es', 117, 'silla', 'noun', 'chair'),
      lexEntry('es', 118, 'puerta', 'noun', 'door'),
    ];
    const ids = ['lex:es:silla|noun', 'lex:es:puerta|noun', 'lex:es:café|noun'];
    const model = new FakeModel().object('review_carriers', {
      items: [
        { n: 1, text: 'La silla es grande.', en: 'The chair is big.' },
        { n: 2, text: 'La puerta del castillo es enorme.', en: 'The castle door is enormous.' }, // unknown words around it → rejected
      ],
    });
    const review = (await setup(model, { ...ES_PACKS, lexicon }).realise(
      makePlan('es', 'review', { reviewItemIds: ids, skills: ['writing'] }),
      seen(ids),
      context,
    )) as ReviewContent;
    expect(model.count('review_carriers')).toBe(1);
    expect(model.last('review_carriers')!.prompt).toContain('1. silla (chair)');
    expect(model.last('review_carriers')!.prompt).not.toContain('café (coffee)'); // it has a pack example
    expect(review.prompts.find((p) => p.itemId === 'lex:es:silla|noun')!.sentence.text).toBe(
      'La silla es grande.',
    );
    const puerta = review.prompts.find((p) => p.itemId === 'lex:es:puerta|noun')!;
    expect(puerta.sentence.text).toBe('puerta'); // bare word, English → target
    expect(puerta.prompt).toBe('produce');
    expect(puerta.cue).toBe('door');
  });

  it('reviews a camera capture that exists only as a snapshot', async () => {
    const state = makeState('es', [
      makeItem('es', 'lex:es:churro|noun', {
        source: 'lens-object',
        snapshot: { text: 'churro', en: 'churro (fried dough)' },
      }),
    ]);
    const review = (await setup().realise(
      makePlan('es', 'review', { reviewItemIds: ['lex:es:churro|noun'], skills: ['writing'] }),
      state,
      context,
    )) as ReviewContent;
    expect(review.prompts[0]).toMatchObject({
      prompt: 'produce',
      cue: 'churro (fried dough)',
      answers: ['churro'],
    });
  });

  it('fails clearly when nothing in the plan exists in the packs', async () => {
    await expect(
      setup().realise(
        makePlan('es', 'review', { reviewItemIds: ['lex:es:nada-de-nada|noun'] }),
        makeState('es'),
        context,
      ),
    ).rejects.toMatchObject({ code: 'missing-content' });
  });
});

describe('script (no model needed)', () => {
  const tutor = setup(null, { script: HI_SCRIPT, lexicon: HI_LEXICON });
  const plan = makePlan('hi', 'script', {
    seed: { scriptIds: ['script:hi:a', 'script:hi:aa'] },
    skills: ['reading', 'listening', 'speaking', 'writing'],
  });

  it('introduces the planned symbols first, then mixes in earlier ones', async () => {
    const state = makeState('hi', [makeItem('hi', 'script:hi:ka'), makeItem('hi', 'script:hi:i')]);
    const script = (await tutor.realise(plan, state, makeContext('hi'))) as ScriptContent;
    expect(script.units.map((u) => u.id)).toEqual(['script:hi:a', 'script:hi:aa']);
    expect(script.prompts.slice(0, 2).map((p) => [p.unitId, p.prompt])).toEqual([
      ['script:hi:a', 'recognize'],
      ['script:hi:aa', 'recognize'],
    ]);
    expect(new Set(script.prompts.map((p) => p.prompt))).toEqual(
      new Set(['recognize', 'listen', 'read-aloud', 'trace']),
    );
    expect(script.prompts.some((p) => p.unitId === 'script:hi:ka')).toBe(true);
    // Earlier symbols are practised, not re-introduced or traced again.
    expect(
      script.prompts
        .filter((p) => p.unitId === 'script:hi:ka')
        .every((p) => p.prompt === 'listen' || p.prompt === 'read-aloud'),
    ).toBe(true);
  });

  it('uses confusable symbols as distractors and always includes the answer', async () => {
    const script = (await tutor.realise(plan, makeState('hi'), makeContext('hi'))) as ScriptContent;
    const recog = script.prompts.find(
      (p) => p.unitId === 'script:hi:a' && p.prompt === 'recognize',
    )!;
    expect(recog.stimulus.text).toBe('अ');
    expect(recog.answer).toBe('a');
    expect(recog.options).toContain('a');
    expect(recog.options).toContain('ā'); // its listed confusable
    const listen = script.prompts.find((p) => p.unitId === 'script:hi:a' && p.prompt === 'listen')!;
    expect(listen.options).toContain('अ');
    expect(listen.options).toContain('आ');
    const aloud = script.prompts.find(
      (p) => p.unitId === 'script:hi:a' && p.prompt === 'read-aloud',
    )!;
    expect(aloud.stimulus).toEqual({ text: 'अब', rom: 'ab', en: 'now' });
  });

  it('picks the next unmet symbols when the plan names none', async () => {
    const state = makeState('hi', [makeItem('hi', 'script:hi:a'), makeItem('hi', 'script:hi:aa')]);
    const script = (await tutor.realise(
      makePlan('hi', 'script'),
      state,
      makeContext('hi'),
    )) as ScriptContent;
    expect(script.units.map((u) => u.id)).toEqual([
      'script:hi:i',
      'script:hi:ii',
      'script:hi:ka',
      'script:hi:kha',
    ]);
  });
});

describe('perception (no model needed)', () => {
  it('builds balanced trials on the contrast with a varying voice', async () => {
    const plan = makePlan('es', 'perception', {
      seed: { soundId: 'sound:es:r-vs-rr' },
      estMinutes: 3,
    });
    const drill = (await setup().realise(
      plan,
      makeState('es'),
      context,
    )) as VoicedPerceptionContent;
    expect(drill.contrast.id).toBe('sound:es:r-vs-rr');
    expect(drill.trials).toHaveLength(18);
    for (const t of drill.trials) {
      expect(t.play).toBe(t.options[t.answerIndex]);
      expect(t.voice).toBeGreaterThanOrEqual(0);
      expect(t.voice).toBeLessThan(PERCEPTION_VOICES);
    }
    expect(new Set(drill.trials.map((t) => t.voice)).size).toBe(PERCEPTION_VOICES); // high variability
    expect(drill.trials.some((t, i) => i > 0 && t.voice === drill.trials[i - 1]!.voice)).toBe(
      false,
    );
    expect(drill.trials.filter((t) => t.answerIndex === 0)).toHaveLength(9);
    expect(new Set(drill.trials.map((t) => t.options[0].text)).size).toBe(4); // every pair is used
    let run = 1;
    for (let i = 1; i < drill.trials.length; i++) {
      run = drill.trials[i]!.answerIndex === drill.trials[i - 1]!.answerIndex ? run + 1 : 1;
      expect(run).toBeLessThanOrEqual(3);
    }
  });

  it('is reproducible for a plan and different between plans', async () => {
    const a = (await setup().realise(
      makePlan('es', 'perception', { id: 'p1' }),
      makeState('es'),
      context,
    )) as VoicedPerceptionContent;
    const again = (await setup().realise(
      makePlan('es', 'perception', { id: 'p1' }),
      makeState('es'),
      context,
    )) as VoicedPerceptionContent;
    const other = (await setup().realise(
      makePlan('es', 'perception', { id: 'p2' }),
      makeState('es'),
      context,
    )) as VoicedPerceptionContent;
    expect(again.trials).toEqual(a.trials);
    expect(other.trials).not.toEqual(a.trials);
  });
});

describe('checkpoint (no model needed)', () => {
  it('samples real words across frequency bands, adds pseudowords, grades imitation, picks a prompt', async () => {
    const cp = (await setup().realise(
      makePlan('es', 'checkpoint', { level: 1.4 }),
      makeState('es'),
      context,
    )) as CheckpointContent;
    const real = cp.vocab.filter((v) => v.real);
    const pseudo = cp.vocab.filter((v) => !v.real);
    expect(real.length).toBeGreaterThanOrEqual(8);
    expect(pseudo.length).toBeGreaterThanOrEqual(6);
    expect(real.every((v) => typeof v.rank === 'number' && !!v.itemId)).toBe(true);
    expect(pseudo.every((v) => v.rank === undefined && v.itemId === undefined)).toBe(true);
    // Not just the easiest words: the sample reaches into every band the lexicon has.
    expect(real.some((v) => v.rank! <= 250)).toBe(true);
    expect(real.some((v) => v.rank! > 500 && v.rank! <= 1250)).toBe(true);
    expect(real.some((v) => v.rank! > 2500)).toBe(true);
    // Real and invented words are mixed, not grouped.
    expect(cp.vocab.slice(0, real.length).some((v) => !v.real)).toBe(true);

    expect(cp.imitation).toHaveLength(6);
    expect(cp.imitation.map((s) => s.b)).toEqual(
      [...cp.imitation.map((s) => s.b)].sort((x, y) => x - y),
    );
    expect(new Set(cp.imitation.map((s) => s.b)).size).toBeGreaterThan(1); // spans below and above the level
    expect(cp.speakingPrompt.en).toBe('Speaking prompt for A1.');
  });

  it('never lets romanisation give away which words are real', async () => {
    const zh = [
      lexEntry('zh', 1, '我', 'pron', 'I', { rom: 'wǒ' }),
      lexEntry('zh', 2, '茶', 'noun', 'tea', { rom: 'chá' }),
    ];
    const packs: FakePacks = {
      lexicon: zh,
      checkpoint: {
        ...ES_PACKS.checkpoint!,
        pseudowords: Array.from({ length: 40 }, (_, i) => `呣${i}`),
      },
    };
    const cp = (await setup(null, packs).realise(
      makePlan('zh', 'checkpoint'),
      makeState('zh'),
      makeContext('zh'),
    )) as CheckpointContent;
    const withRom = cp.vocab.filter((v) => v.rom).length;
    expect(withRom === 0 || withRom === cp.vocab.length).toBe(true);
  });
});

describe('fluency: shadow and retell (no model, nothing new)', () => {
  it('shadow uses fully known pack sentences and two slightly faster rounds', async () => {
    const shadow = (await setup().realise(
      makePlan('es', 'shadow', { reviewItemIds: ['lex:es:café|noun'] }),
      makeState('es'),
      context,
    )) as FluencyContent;
    expect(shadow.kind).toBe('shadow');
    expect(shadow.sentences.length).toBeGreaterThanOrEqual(2);
    expect(shadow.sentences.every((s) => s.tokens.every((t) => !t.isWord || t.known))).toBe(true);
    expect(shadow.sentences.map((s) => s.text)).toContain('El café está en la mesa.');
    expect(shadow.rounds).toHaveLength(2);
    expect(shadow.rounds[1]!).toBeLessThan(shadow.rounds[0]!);
    expect(shadow.prompt).toEqual({
      text: 'Escucha y repite cada frase.',
      en: 'Listen, then say each sentence along with the speaker.',
    });
  });

  it('retell reuses the story the learner just read, in three shrinking rounds', async () => {
    const model = new FakeModel()
      .object('text', {
        title: 'El café',
        title_en: 'The coffee',
        lines: [
          { text: 'Ana quiere un café con leche.', en: 'Ana wants a coffee with milk.' },
          { text: 'El café está en la mesa.', en: 'The coffee is on the table.' },
        ],
      })
      .object('questions', { questions: [] });
    const tutor = setup(model);
    const story = await tutor.realise(
      makePlan('es', 'story', { id: 'story-1' }),
      makeState('es'),
      context,
    );
    const before = model.calls.length;
    const retell = (await tutor.realise(
      makePlan('es', 'retell', { seed: { previousActivityId: 'story-1' } }),
      makeState('es'),
      context,
    )) as FluencyContent;
    expect(model.calls.length).toBe(before); // fluency work never calls the model
    expect(retell.sentences).toEqual(story.kind === 'story' ? story.sentences : []);
    expect(retell.rounds).toHaveLength(3);
    expect(retell.rounds[0]!).toBeGreaterThan(retell.rounds[1]!);
    expect(retell.rounds[1]!).toBeGreaterThan(retell.rounds[2]!);
    expect(retell.prompt.en).toContain('Retell');
  });

  it('retell falls back to known pack sentences when the earlier activity is not in memory', async () => {
    const retell = (await setup().realise(
      makePlan('es', 'retell', { seed: { previousActivityId: 'gone' } }),
      makeState('es'),
      context,
    )) as FluencyContent;
    expect(retell.sentences.length).toBeGreaterThan(0);
    expect(retell.sentences.every((s) => s.tokens.every((t) => !t.isWord || t.known))).toBe(true);
  });

  it('says so when the learner has no fully known material yet', async () => {
    const tutor = createTutor({
      model: null,
      content: fakeContent(ES_PACKS),
      tools: fakeTools(ES_LEXICON),
      engine: fakeEngine({ knownB: -1 }),
    });
    await expect(
      tutor.realise(makePlan('es', 'shadow'), makeState('es'), context),
    ).rejects.toMatchObject({ code: 'not-enough-material' });
  });
});

describe('feedback (rule 7; built without a model)', () => {
  const tired = makeError('e1', {
    said: 'Yo soy cansado',
    corrected: 'Yo estoy cansado',
    category: 'grammar',
    itemId: 'gram:es:ser-vs-estar',
    note: 'Use estar for how you feel.',
  });

  it('prompts for self-repair when the form was seen before — with a clue that withholds the answer', async () => {
    const state = makeState('es', [], [tired]);
    const ctx = makeContext('es', { grammarSeen: ['gram:es:ser-vs-estar'] });
    const fb = (await setup().realise(
      makePlan('es', 'feedback', { seed: { errorIds: ['e1'] } }),
      state,
      ctx,
    )) as FeedbackContent;
    const item = fb.items[0]!;
    expect(item.move).toBe('prompt');
    expect(item.grammar?.id).toBe('gram:es:ser-vs-estar');
    expect(item.clue).toContain('You said: “Yo soy cansado”.');
    expect(item.clue.toLowerCase()).not.toContain('estoy'); // never hands over the answer (rule 11)
    expect(item.clue).toContain('Spanish has two verbs for "to be"'); // quoted from the vetted grammar point
    expect(item.retry).toMatchObject({
      prompt: 'produce',
      answers: ['Yo estoy cansado'],
      itemId: 'gram:es:ser-vs-estar',
    });
    expect(item.retry.cue).toContain('Yo soy cansado');
    expect(item.retry.cue).not.toContain('estoy');
  });

  it('models the form when it is new to the learner, then retrieves just the part that was wrong', async () => {
    const fb = (await setup().realise(
      makePlan('es', 'feedback', { seed: { errorIds: ['e1'] } }),
      makeState('es', [], [tired]),
      makeContext('es'),
    )) as FeedbackContent;
    const item = fb.items[0]!;
    expect(item.move).toBe('model');
    expect(item.clue).toContain('“Yo estoy cansado”');
    expect(item.clue).toContain('Use estar for how you feel.');
    expect(item.retry.prompt).toBe('cloze');
    expect(item.retry.sentence.tokens[item.retry.gapTokenIndex!]!.surface).toBe('estoy');
    expect(item.retry.answers).toEqual(['estoy']);
  });

  it('counts an earlier successful self-repair, or real encounters with the item, as "seen"', async () => {
    const repaired = { ...tired, id: 'e2', repaired: 1 };
    const vocab = makeError('e3', {
      said: 'Quiero un ventana',
      corrected: 'Quiero una jarra',
      category: 'vocabulary',
      itemId: 'lex:es:jarra|noun',
      note: '"Jarra" is a jug.',
    });
    const onlyFromError = makeError('e4', {
      said: 'Como pan en el ventana',
      corrected: 'Como pan en la ventana',
      category: 'agreement',
      itemId: 'lex:es:ventana|noun',
    });
    const state = makeState(
      'es',
      [
        makeItem('es', 'lex:es:jarra|noun', { encounters: 4, source: 'story' }),
        makeItem('es', 'lex:es:ventana|noun', { encounters: 1, recalls: 0, source: 'error' }),
      ],
      [repaired, vocab, onlyFromError],
    );
    const fb = (await setup().realise(
      makePlan('es', 'feedback', { seed: { errorIds: ['e2', 'e3', 'e4'] } }),
      state,
      makeContext('es'),
    )) as FeedbackContent;
    expect(fb.items.map((i) => i.move)).toEqual(['prompt', 'prompt', 'model']);
    expect(fb.items[1]!.clue).toContain('One word here is not the one you want');
    expect(fb.items[1]!.clue.toLowerCase()).not.toContain('jarra');
    expect(fb.items[1]!.grammar).toBeUndefined();
  });

  it('never works on more than three errors, and keeps every note within two sentences', async () => {
    const errors = Array.from({ length: 5 }, (_, i) =>
      makeError(`e${i}`, {
        ts: i,
        said: `Yo soy cansado ${i}`,
        corrected: `Yo estoy cansado ${i}`,
        note: 'One. Two. Three. Four.',
      }),
    );
    const fb = (await setup().realise(
      makePlan('es', 'feedback'),
      makeState('es', [], errors),
      makeContext('es'),
    )) as FeedbackContent;
    expect(fb.items).toHaveLength(3);
    expect(fb.items.map((i) => i.error.id)).toEqual(['e4', 'e3', 'e2']); // newest unrepaired first
    for (const item of fb.items) {
      expect(item.clue).toContain('One. Two.');
      expect(item.clue).not.toContain('Three.');
      expect(item.retry.answers.length).toBeGreaterThan(0);
    }
  });

  it('matches an untagged error to a vetted grammar point by its listed common error', async () => {
    const untagged = makeError('e9', {
      said: 'Yo soy cansado',
      corrected: 'Yo estoy cansado',
      itemId: undefined,
    });
    const fb = (await setup().realise(
      makePlan('es', 'feedback', { seed: { errorIds: ['e9'] } }),
      makeState('es', [], [untagged]),
      makeContext('es', { grammarSeen: ['gram:es:ser-vs-estar'] }),
    )) as FeedbackContent;
    expect(fb.items[0]!.grammar?.id).toBe('gram:es:ser-vs-estar');
    expect(fb.items[0]!.move).toBe('prompt');
  });

  it('says a spoken retry aloud when the plan is speaking-only', async () => {
    const fb = (await setup().realise(
      makePlan('es', 'feedback', { seed: { errorIds: ['e1'] }, skills: ['speaking'] }),
      makeState('es', [], [tired]),
      makeContext('es', { grammarSeen: ['gram:es:ser-vs-estar'] }),
    )) as FeedbackContent;
    expect(fb.items[0]!.retry).toMatchObject({ prompt: 'speak', skill: 'speaking' });
  });

  it('fails clearly when there is nothing to work on', async () => {
    await expect(
      setup().realise(makePlan('es', 'feedback'), makeState('es'), makeContext('es')),
    ).rejects.toMatchObject({ code: 'missing-content' });
  });
});
