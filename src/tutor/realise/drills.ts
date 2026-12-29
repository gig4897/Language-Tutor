/**
 * Activities that run from the packs alone, with no model: script, perception and checkpoint.
 * All choices are seeded by the plan id, so a retry shows the same activity.
 */
import { cefrToB, CEFR_LEVELS } from '@/contracts';
import type {
  ActivityPlan,
  CheckpointContent,
  LearnerState,
  LexEntry,
  PerceptionContent,
  ScriptContent,
  ScriptUnit,
  Text,
} from '@/contracts';
import type { Ctx } from '../ctx';
import { TutorError } from '../errors';
import { clamp, rng, shuffle, uniq } from '../util';

/* ───────────────────────────── script ───────────────────────────── */

type ScriptPrompt = ScriptContent['prompts'][number];
const TRACEABLE = new Set([
  'letter',
  'vowel',
  'vowel-sign',
  'consonant',
  'conjunct',
  'diacritic',
  'character',
  'component',
  'numeral',
]);
const NEW_UNITS_DEFAULT = 4;
const EARLIER_UNITS = 4;

export async function realiseScript(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
): Promise<ScriptContent> {
  const all = (await ctx.packs.script(plan.lang)).slice().sort((a, b) => a.order - b.order);
  if (!all.length) throw new TutorError('missing-content', `No script pack for ${plan.lang}.`);
  const random = rng(`${plan.id}:script`);

  const seeded = (plan.seed.scriptIds ?? [])
    .map((id) => all.find((u) => u.id === id))
    .filter((u): u is ScriptUnit => !!u);
  const units = seeded.length
    ? seeded
    : all.filter((u) => !state.items.has(u.id)).slice(0, NEW_UNITS_DEFAULT);
  const fresh = new Set(units.map((u) => u.id));
  // Earlier symbols, most overdue first, are mixed in so new ones are told apart from old ones.
  const earlier = all
    .filter((u) => !fresh.has(u.id) && state.items.has(u.id))
    .sort((a, b) => (state.items.get(a.id)?.dueAt ?? 0) - (state.items.get(b.id)?.dueAt ?? 0))
    .slice(0, EARLIER_UNITS);
  const focus = units.length ? units : earlier;
  if (!focus.length) throw new TutorError('missing-content', 'No script units to practise.');

  const label = (u: ScriptUnit): Text => ({
    text: u.symbol,
    rom: u.rom,
    en: u.name ?? u.note ?? `sounds like “${u.rom}”`,
  });
  const distractors = (unit: ScriptUnit, field: 'rom' | 'symbol'): string[] => {
    const confusable = unit.confusables
      .map((s) => all.find((u) => u.symbol === s))
      .filter((u): u is ScriptUnit => !!u);
    const near = all
      .filter((u) => u.kind === unit.kind && u.id !== unit.id)
      .sort((a, b) => Math.abs(a.order - unit.order) - Math.abs(b.order - unit.order));
    return uniq(
      [...confusable, ...near].map((u) => u[field]).filter((v) => v && v !== unit[field]),
    ).slice(0, 3);
  };
  const withOptions = (
    prompt: ScriptPrompt,
    unit: ScriptUnit,
    field: 'rom' | 'symbol',
  ): ScriptPrompt => {
    const others = distractors(unit, field);
    return others.length >= 2
      ? { ...prompt, options: shuffle([unit[field], ...others], random) }
      : prompt;
  };

  const prompts: ScriptPrompt[] = [];
  // 1. Meet each new symbol: see it, say what it is.
  for (const unit of units)
    prompts.push(
      withOptions(
        { unitId: unit.id, prompt: 'recognize', stimulus: label(unit), answer: unit.rom },
        unit,
        'rom',
      ),
    );
  // 2. Then the harder directions, old and new mixed: hear → pick, read a word aloud, write it.
  const second: ScriptPrompt[] = [];
  for (const unit of [...units, ...earlier]) {
    second.push(
      withOptions(
        { unitId: unit.id, prompt: 'listen', stimulus: label(unit), answer: unit.symbol },
        unit,
        'symbol',
      ),
    );
    const example = unit.examples[Math.floor(random() * unit.examples.length)];
    if (example)
      second.push({
        unitId: unit.id,
        prompt: 'read-aloud',
        stimulus: example,
        answer: example.rom ?? example.text,
      });
    if (fresh.has(unit.id) && TRACEABLE.has(unit.kind))
      second.push({ unitId: unit.id, prompt: 'trace', stimulus: label(unit), answer: unit.symbol });
  }
  prompts.push(...spread(shuffle(second, random)));
  return { kind: 'script', units: focus, prompts };
}

/** Avoid the same unit twice in a row where possible. */
function spread(prompts: ScriptPrompt[]): ScriptPrompt[] {
  const rest = prompts.slice();
  const out: ScriptPrompt[] = [];
  while (rest.length) {
    const prev = out[out.length - 1];
    let index = rest.findIndex((p) => p.unitId !== prev?.unitId);
    if (index < 0) index = 0;
    out.push(...rest.splice(index, 1));
  }
  return out;
}

/* ───────────────────────────── perception ───────────────────────────── */

/** A perception trial plus the voice to play it in (extra field; the speech hub maps it to a real voice). */
export type PerceptionTrial = PerceptionContent['trials'][number] & { voice: number };
export type VoicedPerceptionContent = Omit<PerceptionContent, 'trials'> & {
  trials: PerceptionTrial[];
};

/** How many voice slots trials are spread over (high-variability training needs several). */
export const PERCEPTION_VOICES = 4;

export async function realisePerception(
  ctx: Ctx,
  plan: ActivityPlan,
): Promise<VoicedPerceptionContent> {
  const sounds = (await ctx.packs.sounds(plan.lang)).slice().sort((a, b) => a.order - b.order);
  const contrast = plan.seed.soundId ? sounds.find((s) => s.id === plan.seed.soundId) : sounds[0];
  if (!contrast)
    throw new TutorError(
      'missing-content',
      `No sound contrast ${plan.seed.soundId ?? ''} in the ${plan.lang} pack.`,
    );

  const random = rng(`${plan.id}:perception`);
  const count = clamp(Math.round((plan.estMinutes || 3) * 6), 8, 24);
  // Balanced answers (half A, half B), never more than three of the same side in a row.
  const sides = balanced(count, random);
  const trials: PerceptionTrial[] = [];
  let pairs = shuffle(contrast.pairs, random);
  let voices = shuffle([...Array(PERCEPTION_VOICES).keys()], random);
  let lastVoice = -1;
  for (let i = 0; i < count; i++) {
    if (i > 0 && i % pairs.length === 0) pairs = shuffle(contrast.pairs, random);
    if (i > 0 && i % PERCEPTION_VOICES === 0)
      voices = shuffle([...Array(PERCEPTION_VOICES).keys()], random);
    const pair = pairs[i % pairs.length];
    if (!pair) continue;
    let voice = voices[i % PERCEPTION_VOICES] as number;
    if (voice === lastVoice) voice = (voice + 1) % PERCEPTION_VOICES;
    lastVoice = voice;
    const answerIndex = sides[i] as 0 | 1;
    trials.push({
      play: answerIndex === 0 ? pair.a : pair.b,
      options: [pair.a, pair.b],
      answerIndex,
      voice,
    });
  }
  return { kind: 'perception', contrast, trials };
}

function balanced(count: number, random: () => number): Array<0 | 1> {
  const base: Array<0 | 1> = [];
  for (let i = 0; i < count; i++) base.push(i % 2 === 0 ? 0 : 1);
  for (let attempt = 0; attempt < 20; attempt++) {
    const order = shuffle(base, random);
    let run = 1;
    let ok = true;
    for (let i = 1; i < order.length; i++) {
      run = order[i] === order[i - 1] ? run + 1 : 1;
      if (run > 3) {
        ok = false;
        break;
      }
    }
    if (ok) return order;
  }
  return base;
}

/* ───────────────────────────── checkpoint ───────────────────────────── */

/** Frequency bands for the yes/no vocabulary test, cut at the CEFR anchors of the difficulty scale. */
export const CHECKPOINT_BANDS: Array<[from: number, to: number]> = [
  [1, 250],
  [251, 500],
  [501, 1250],
  [1251, 2500],
  [2501, 4500],
  [4501, Number.POSITIVE_INFINITY],
];
const REAL_PER_BAND = 4;
const IMITATION_COUNT = 6;

export async function realiseCheckpoint(ctx: Ctx, plan: ActivityPlan): Promise<CheckpointContent> {
  const lang = plan.lang;
  const pack = await ctx.packs.checkpoint(lang);
  if (!pack) throw new TutorError('missing-content', `No checkpoint pack for ${lang}.`);
  const lex = await ctx.packs.lexicon(lang);
  const random = rng(`${plan.id}:checkpoint`);
  const showRom = plan.constraints.romanization === 'shown';

  const testable = lex.entries.filter(
    (e) => e.pos !== 'name' && e.pos !== 'phrase' && !/\s/.test(e.lemma),
  );
  const real: LexEntry[] = [];
  for (const [from, to] of CHECKPOINT_BANDS) {
    real.push(
      ...shuffle(
        testable.filter((e) => e.rank >= from && e.rank <= to),
        random,
      ).slice(0, REAL_PER_BAND),
    );
  }
  const taken = new Set(real.map((e) => e.lemma));
  const pseudo = shuffle(
    pack.pseudowords.filter((w) => !taken.has(w) && !lex.byForm.has(w)),
    random,
  ).slice(0, Math.max(6, Math.round(real.length / 3)));

  let vocab: CheckpointContent['vocab'] = [
    ...real.map((e) => ({ text: e.lemma, real: true, rank: e.rank, itemId: e.id })),
    ...pseudo.map((text) => ({ text, real: false })),
  ];
  if (showRom) {
    // Romanise real and invented words the same way, or leave it off for all: its presence must not give the answer away.
    const roms = await Promise.all(vocab.map((v) => ctx.annotator.romanize(lang, v.text)));
    if (roms.every((r) => !!r)) vocab = vocab.map((v, i) => ({ ...v, rom: roms[i] }));
  }
  vocab = shuffle(vocab, random);

  // Elicited imitation: graded from just below the learner's level to just above it.
  const at = clamp(Math.floor(plan.level), 1, CEFR_LEVELS.length) - 1;
  const wanted = [Math.max(0, at - 1), at, Math.min(CEFR_LEVELS.length - 1, at + 1)].map(
    (i) => CEFR_LEVELS[i] as string,
  );
  const used = new Set<string>();
  const imitation: CheckpointContent['imitation'] = [];
  for (const cefr of wanted) {
    const picks = shuffle(
      pack.imitation.filter((s) => s.cefr === cefr && !used.has(s.text)),
      random,
    ).slice(0, IMITATION_COUNT / 3);
    for (const s of picks) {
      used.add(s.text);
      const rom =
        plan.constraints.romanization === 'off'
          ? undefined
          : (s.rom ?? (await ctx.annotator.romanize(lang, s.text)));
      imitation.push({ text: s.text, en: s.en, b: cefrToB(s.cefr), ...(rom ? { rom } : {}) });
    }
  }
  // Top up from the nearest levels if a level had too few sentences.
  if (imitation.length < IMITATION_COUNT) {
    const rest = pack.imitation
      .filter((s) => !used.has(s.text))
      .sort(
        (a, b) => Math.abs(cefrToB(a.cefr) - plan.level) - Math.abs(cefrToB(b.cefr) - plan.level),
      );
    for (const s of rest.slice(0, IMITATION_COUNT - imitation.length))
      imitation.push({
        text: s.text,
        en: s.en,
        b: cefrToB(s.cefr),
        ...(s.rom ? { rom: s.rom } : {}),
      });
  }
  imitation.sort((a, b) => a.b - b.b || a.text.length - b.text.length);

  const levelPrompts = pack.prompts.filter((p) => p.cefr === CEFR_LEVELS[at]);
  const pool = levelPrompts.length
    ? levelPrompts
    : pack.prompts
        .slice()
        .sort(
          (a, b) => Math.abs(cefrToB(a.cefr) - plan.level) - Math.abs(cefrToB(b.cefr) - plan.level),
        )
        .slice(0, 2);
  const chosen = pool[Math.floor(random() * pool.length)];
  if (!chosen)
    throw new TutorError('missing-content', `The ${lang} checkpoint pack has no speaking prompts.`);
  // Speaking prompts are authored in English (the learner's language), so text and meaning coincide.
  return {
    kind: 'checkpoint',
    vocab,
    imitation,
    speakingPrompt: { text: chosen.en, en: chosen.en },
  };
}
