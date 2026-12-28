/**
 * With no model connected every plan must be buildable from the packs. Two hundred plans in a
 * row for a brand-new learner and one placed at A2, playing plausible outcomes in between; then
 * the `avoid` list on its own.
 */
import { describe, expect, it } from 'vitest';
import { ACTIVITY_KINDS, type ActivityKind, type ActivityPlan } from '@/contracts/activity';
import type { LangCode } from '@/contracts/languages';
import type { Profile } from '@/contracts/learner';
import { createEngine } from './engine';
import { knownMaterial } from './material';
import { DAY_MS, FLUENCY_MIN_SENTENCES, HOUR_MS, MINUTE_MS } from './params';
import { emptyProfile } from './profile';
import type { EngineState } from './state';
import {
  Log,
  T0,
  fakeContent,
  makePacks,
  mulberry32,
  playPlan,
  shuffled,
  type FakePacks,
} from './testkit';

const engine = createEngine({ timeZone: 'UTC' });
const LAST_RESORT: ActivityKind[] = ['review', 'script', 'perception'];

/** Fully known example sentences, counted from first principles (the fake words split on spaces). */
function readableSentences(
  packs: FakePacks,
  state: EngineState,
  now: number,
  ids?: string[],
): number {
  const known = new Set(
    packs.lexicon.filter((e) => engine.isKnown(state, e.id, e.b, now)).map((e) => e.lemma),
  );
  return packs.lexicon
    .filter((e) => known.has(e.lemma) && (!ids || ids.includes(e.id)))
    .flatMap((e) => e.examples ?? [])
    .filter((x) =>
      x.text
        .replace('.', '')
        .split(' ')
        .every((word) => known.has(word)),
    ).length;
}

function assertBuildable(
  plan: ActivityPlan,
  packs: FakePacks,
  state: EngineState,
  now: number,
  step: string,
) {
  const ids = new Set(
    [packs.lexicon, packs.chunks, packs.grammar, packs.script, packs.sounds, packs.slang]
      .flat()
      .map((entry) => entry.id),
  );
  const named = [...plan.reviewItemIds, ...plan.newItemIds, ...(plan.seed.scriptIds ?? [])];
  if (plan.seed.soundId) named.push(plan.seed.soundId);
  for (const id of named) expect(ids.has(id), `${step}: ${id}`).toBe(true);
  if (plan.kind === 'culture') {
    // A culture reading is the vetted note as written (or one slang entry and its example).
    const note = packs.culture.find((entry) => entry.id === plan.seed.cultureId);
    const slang = packs.slang.find((entry) => entry.id === plan.seed.slangId);
    expect(!!note || !!slang, `${step}: names a note`).toBe(true);
    if (note) expect(note.keyTerms.length, step).toBeGreaterThan(0);
    if (note) expect(note.id in state.seenCulture, `${step}: not read before`).toBe(false);
    expect(plan.constraints.maxNewItems, step).toBeLessThanOrEqual(8);
  } else if (plan.kind !== 'checkpoint')
    expect(named.length, `${step}: names material`).toBeGreaterThan(0);
  if (plan.kind === 'story') {
    // A reading from the packs: every word it is built around has an example sentence to read,
    // and it stays a micro-text (rule 3).
    const examples = new Map(packs.lexicon.map((entry) => [entry.id, entry.examples?.length ?? 0]));
    for (const id of named) expect(examples.get(id), `${step}: ${id} has a sentence`).toBeGreaterThan(0);
    expect(plan.newItemIds.length, step).toBeLessThanOrEqual(3);
    expect(plan.constraints.maxNewItems, step).toBeLessThanOrEqual(5);
    expect(plan.constraints.lengthTokens, step).toBeLessThanOrEqual(24);
    if (plan.level < 1) expect(plan.constraints.lengthTokens, step).toBe(14);
    for (const id of plan.newItemIds) expect(state.items.has(id), `${step}: ${id} is new`).toBe(false);
  }
  if (plan.strand === 'fluency') {
    expect(readableSentences(packs, state, now, plan.reviewItemIds), step).toBeGreaterThanOrEqual(
      FLUENCY_MIN_SENTENCES,
    );
  }
}

async function run(lang: LangCode, placed: 'A2' | null, seed: number): Promise<ActivityPlan[]> {
  const packs = makePacks(lang);
  const content = fakeContent(packs);
  const rng = mulberry32(seed);
  const log = new Log();
  const profile: Profile = emptyProfile();
  let now = T0;
  if (placed) {
    log.append(engine.placementEvents({ lang, selfReport: placed }), now - HOUR_MS);
    profile.startedLevel = { [lang]: placed };
  }
  const learner = {
    theta: placed ? 2 : 0.6,
    recall: 0.85,
    canSpeak: true,
    canListen: true,
    outsideWords: placed ? 500 : 0,
  };
  const plans: ActivityPlan[] = [];
  let previous: ActivityPlan | undefined;
  for (let i = 0; i < 200; i++) {
    const state = engine.reduce(lang, log.events, packs.lexicon, now);
    let avoid: ActivityKind[] | undefined;
    if (rng() < 0.35) {
      // Any kinds at all, as long as one that can always run is left.
      const spare = shuffled(
        LAST_RESORT.filter((kind) => kind !== 'script' || packs.script.length > 0),
        rng,
      )[0]!;
      const others = ACTIVITY_KINDS.filter((kind) => kind !== spare);
      avoid = shuffled(others, rng).slice(0, 1 + Math.floor(rng() * others.length));
    }
    const plan = await engine.nextActivity({
      state,
      profile,
      content,
      now,
      hasModel: false,
      canListen: true,
      canSpeak: true,
      previous,
      avoid,
    });
    const step = `plan ${i} (${plan.kind})`;
    expect(plan.needsModel, step).toBe(false);
    if (avoid) expect(avoid, step).not.toContain(plan.kind);
    assertBuildable(plan, packs, state, now, step);

    const ms = Math.round(plan.estMinutes * MINUTE_MS * (0.75 + 0.5 * rng()));
    now += ms;
    log.append(playPlan(plan, state, packs, rng, now, ms, learner), now);
    // Mostly the next activity straight away; now and then the next day, or after a few days off.
    now += rng() < 0.12 ? DAY_MS * (1 + Math.floor(rng() * 3)) : 10_000;
    previous = plan;
    plans.push(plan);
  }
  return plans;
}

describe.each<LangCode>(['es', 'hi'])('200 plans in a row with no model (%s)', (lang) => {
  it.each([1, 2])('a brand-new learner can always do what is planned (seed %i)', async (seed) => {
    const plans = await run(lang, null, seed);
    const firstFluency = plans.findIndex((plan) => plan.strand === 'fluency');
    expect(firstFluency).toBeGreaterThan(1); // not before there is something to read …
    expect(plans.filter((plan) => plan.strand === 'fluency').length).toBeGreaterThan(20); // … then often
    // There is something to read from the start: glossed sentences and culture notes from the
    // packs, at a modest share, and never a conversation.
    const kinds = plans.map((plan) => plan.kind);
    expect(kinds.filter((kind) => kind === 'story').length).toBeGreaterThan(10);
    expect(kinds.filter((kind) => kind === 'culture').length).toBeGreaterThan(3);
    expect(plans.slice(0, 12).some((plan) => plan.strand === 'input')).toBe(true);
    const input = plans.filter((plan) => plan.strand === 'input').length / plans.length;
    expect(input).toBeGreaterThan(0.1);
    expect(input).toBeLessThan(0.4);
    for (const kind of ['task', 'retell', 'feedback']) expect(kinds).not.toContain(kind);
    // No culture note is read twice.
    const notes = plans.flatMap((plan) => plan.seed.cultureId ?? []);
    expect(new Set(notes).size).toBe(notes.length);
  });

  it.each([1, 2])(
    'a learner placed at A2 can always do what is planned (seed %i)',
    async (seed) => {
      const plans = await run(lang, 'A2', seed);
      expect(plans.slice(0, 10).some((plan) => plan.strand === 'fluency')).toBe(true);
    },
  );
});

describe('fluency work without a model needs sentences, not just words', () => {
  /** Everything else that can run from the packs. */
  const NOT_FLUENCY: ActivityKind[] = [...LAST_RESORT, 'story', 'culture'];

  const ask = async (packs: FakePacks, avoid: ActivityKind[] = NOT_FLUENCY) => {
    const log = new Log();
    log.append(engine.placementEvents({ lang: 'es', selfReport: 'A2' }), T0 - HOUR_MS);
    const state = engine.reduce('es', log.events, packs.lexicon, T0);
    return engine.nextActivity({
      state,
      profile: emptyProfile(),
      content: fakeContent(packs),
      now: T0,
      hasModel: false,
      canListen: true,
      canSpeak: true,
      avoid, // ignored if there is nothing else, so what is left is fluency work or not
    });
  };

  it('is planned when the packs have enough, and not one sentence short of it', async () => {
    const packs = makePacks('es');
    const only = (count: number): FakePacks => ({
      ...packs,
      lexicon: packs.lexicon.map((entry, i) => ({
        ...entry,
        examples:
          i < count
            ? [{ text: `${entry.lemma} w1`, en: `s${i}`, source: 'authored' as const }]
            : undefined,
      })),
    });
    expect((await ask(only(FLUENCY_MIN_SENTENCES))).strand).toBe('fluency');
    // One short: no fluency work, whatever else is being avoided.
    expect((await ask(only(FLUENCY_MIN_SENTENCES - 1))).strand).not.toBe('fluency');
    // There is still something to read from the packs …
    const short = await ask(only(FLUENCY_MIN_SENTENCES - 1), LAST_RESORT);
    expect(short.strand).toBe('input');
    expect(short.needsModel).toBe(false);
    // … and with nothing to read at all, it is language-focused work.
    const bare = { ...only(0), culture: [], slang: [] };
    expect((await ask(bare, [])).strand).toBe('language');
  });

  it('matches inflected forms, punctuation, elision and unspaced Mandarin; unknown words disqualify', () => {
    const packs = makePacks('es');
    const entry = (lemma: string, forms: string[], text: string) => ({
      ...packs.lexicon[0]!,
      id: `lex:es:${lemma}|noun`,
      lemma,
      forms,
      examples: [{ text, en: text, source: 'authored' as const }],
    });
    const count = (lang: LangCode, entries: ReturnType<typeof entry>[], unknown = '') =>
      knownMaterial(lang, entries, entries, (e) => e.lemma !== unknown, 99).sentences;
    const es = [entry('comer', ['como'], '¿Como pan?'), entry('pan', [], 'Pan y 3 vinos.')];
    expect(count('es', es)).toBe(1); // "y" and "vinos" are not in the lexicon
    expect(count('es', es, 'pan')).toBe(0);
    expect(count('fr', [entry('le', ["l'"], 'L’homme.'), entry('homme', [], 'Homme !')])).toBe(2);
    const zh = [
      entry('我', [], '我是我。'),
      entry('是', [], '是'),
      entry('学生', [], '我是学生。'),
    ];
    expect(count('zh', zh)).toBe(3);
    expect(count('zh', zh, '学生')).toBe(2);
  });
});

describe('avoid', () => {
  const at = (options: {
    hasModel: boolean;
    avoid?: ActivityKind[];
    lang?: LangCode;
    packs?: FakePacks;
  }) => {
    const lang = options.lang ?? 'hi';
    const packs = options.packs ?? makePacks(lang);
    return engine.nextActivity({
      state: engine.reduce(lang, [], packs.lexicon, T0),
      profile: emptyProfile(),
      content: fakeContent(packs),
      now: T0,
      hasModel: options.hasModel,
      canListen: true,
      canSpeak: true,
      avoid: options.avoid,
    });
  };

  it('an empty list changes nothing', async () => {
    expect(await at({ hasModel: true, avoid: [] })).toEqual(await at({ hasModel: true }));
  });

  it.each([true, false])(
    'takes the next best kind each time one is ruled out (model: %s)',
    async (hasModel) => {
      const avoid: ActivityKind[] = [];
      for (;;) {
        const plan = await at({ hasModel, avoid });
        if (avoid.includes(plan.kind)) break;
        avoid.push(plan.kind);
      }
      expect(avoid).toEqual(expect.arrayContaining(LAST_RESORT)); // all three were on offer
    },
  );

  it.each(LAST_RESORT)('%s can serve when everything else is ruled out', async (kind) => {
    const avoid = ACTIVITY_KINDS.filter((other) => other !== kind);
    for (const hasModel of [true, false]) expect((await at({ hasModel, avoid })).kind).toBe(kind);
  });

  it('is ignored when it rules out everything, rather than failing', async () => {
    for (const hasModel of [true, false]) {
      const plan = await at({ hasModel, avoid: [...ACTIVITY_KINDS] });
      expect(plan).toEqual(await at({ hasModel }));
    }
  });
});

it('avoid also holds for a checkpoint that is due and for feedback after a task', async () => {
  const packs = makePacks('es');
  const log = new Log();
  const profile = emptyProfile();
  const common = {
    profile,
    content: fakeContent(packs),
    hasModel: true,
    canListen: true,
    canSpeak: true,
  };
  const task = await engine.nextActivity({
    ...common,
    state: engine.reduce('es', [], packs.lexicon, T0),
    now: T0,
    avoid: ACTIVITY_KINDS.filter((kind) => kind !== 'task'),
  });
  expect(task.kind).toBe('task');
  // Five hours of study in one go, with errors: both the checkpoint and the feedback are now due.
  const state0 = engine.reduce('es', [], packs.lexicon, T0);
  let now = T0;
  for (let i = 0; i < 40; i++) {
    now += 10 * MINUTE_MS;
    log.append(
      playPlan({ ...task, id: `task-${i}` }, state0, packs, mulberry32(1), now, 10 * MINUTE_MS, {
        theta: 1,
        recall: 0.9,
        canSpeak: true,
        canListen: true,
      }),
      now,
    );
  }
  const state = engine.reduce('es', log.events, packs.lexicon, now);
  const kindWith = async (avoid: ActivityKind[]) =>
    (await engine.nextActivity({ ...common, state, now, avoid })).kind;
  expect(await kindWith([])).toBe('checkpoint');
  expect(await kindWith(['checkpoint'])).toBe('feedback');
  expect(['checkpoint', 'feedback']).not.toContain(await kindWith(['checkpoint', 'feedback']));
});
