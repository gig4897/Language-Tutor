/**
 * `record` — the ONLY way UI code turns something the learner did into events.
 *
 * Every helper is pure: it takes the outcome (plus the current LearnerState where the decision
 * depends on it) and returns the NewEvent[] to hand to EventStore.append(). What counts as
 * evidence of memory and of ability is decided here and in the reducers, nowhere else.
 *
 * `now` is optional everywhere. When given, events are stamped now, now+1, now+2 … so their
 * replay order is the order listed here; otherwise the store stamps them.
 *
 * See README.md in this directory for one worked example per helper.
 */
import type { ActivityPlan, Sentence } from '@/contracts/activity';
import type { LexEntry } from '@/contracts/content';
import { cefrToB, rankToB } from '@/contracts/difficulty';
import type { LangCode } from '@/contracts/languages';
import type {
  A11yPrefs,
  ErrorLoggedEvent,
  ItemSnapshot,
  ItemSource,
  LearnerError,
  LearnerState,
  NewEvent,
  ProductionMeasures,
  PromptKind,
  Rating,
  Skill,
  Strand,
} from '@/contracts/learner';
import { errorItemId, itemKindOf } from './ids';
import { lexIndex } from './reduce';
import {
  CHECKPOINT_MAX_FALSE_ALARMS,
  CHECKPOINT_MIN_VOCAB_ITEMS,
  PRODUCTION_MIN_TOKENS,
  READ_EVIDENCE_WORDS,
  W_CHECKPOINT_IMITATION,
  W_CHECKPOINT_VOCAB,
  W_COMPREHENSION,
  W_TASK_GOAL,
  W_TASK_GOAL_RECEPTIVE,
} from './params';
import { isStartedLevel, sanitizeA11y } from './profile';

/* ───────────────────────────────── utilities ───────────────────────────────── */

/** Stamp events with increasing timestamps so that they replay in the order given. */
function stamp(events: NewEvent[], now: number | undefined): NewEvent[] {
  if (now === undefined || !Number.isFinite(now)) return events;
  return events.map((event, i) => ({ ...event, ts: now + i }));
}

/** Drop undefined fields so events are clean JSON. */
function clean<T extends object>(value: T): T {
  const out = {} as Record<string, unknown>;
  for (const [key, v] of Object.entries(value)) if (v !== undefined) out[key] = v;
  return out as T;
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

function safeMs(ms: number): number {
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
}

function completedEvent(
  plan: Pick<ActivityPlan, 'id' | 'kind' | 'strand' | 'lang'>,
  outcome: { ms: number; completed: boolean },
  extra: {
    tutorTokens?: number;
    learnerTokens?: number;
    coverage?: number;
    taskId?: string;
    variationId?: string;
    cultureId?: string;
    goalMet?: boolean;
  } = {},
): NewEvent {
  // The contract requires a strand; checkpoints have none, and the reducers ignore it for them.
  const strand: Strand = plan.strand ?? 'language';
  return clean({
    type: 'activity.completed' as const,
    lang: plan.lang,
    activityId: plan.id,
    kind: plan.kind,
    strand,
    ms: safeMs(outcome.ms),
    completed: !!outcome.completed,
    ...extra,
  });
}

const PROMPT_SKILL: Record<'recognize' | 'listen' | 'read-aloud' | 'trace', Skill> = {
  recognize: 'reading',
  listen: 'listening',
  'read-aloud': 'speaking',
  trace: 'writing',
};

/* ─────────────────────────────────── grading ───────────────────────────────── */

/**
 * Map an answer to an FSRS grade, so no screen invents its own mapping.
 *  wrong → 1 (again) · a near miss (typo-level) or a correct answer that needed help → 2 (hard)
 *  correct → 3 (good) · correct and the learner said it was effortless → 4 (easy)
 */
export function grade(answer: {
  correct: boolean;
  close?: boolean;
  assisted?: boolean;
  effortless?: boolean;
}): Rating {
  if (!answer.correct) return answer.close ? 2 : 1;
  if (answer.assisted) return 2;
  return answer.effortless ? 4 : 3;
}

/* ──────────────────────────────── items & reviews ──────────────────────────── */

/** An item entered the learner's world outside of the helpers below (rarely needed directly). */
export function introduce(input: {
  lang: LangCode;
  itemId: string;
  source: ItemSource;
  snapshot?: ItemSnapshot;
  now?: number;
}): NewEvent[] {
  return stamp(
    [
      clean({
        type: 'item.introduced' as const,
        lang: input.lang,
        itemId: input.itemId,
        source: input.source,
        snapshot: input.snapshot,
      }),
    ],
    input.now,
  );
}

export interface ReviewInput {
  state: LearnerState;
  itemId: string;
  prompt: PromptKind;
  skill: Skill;
  rating: Rating;
  /** Response time, ms. */
  ms: number;
  /** A hint, gloss or romanisation reveal was used, or the answer had just been shown. */
  assisted: boolean;
  activityId?: string;
  /** Where the item came from, if this review is also its introduction (no-model reviews). */
  source?: ItemSource;
  snapshot?: ItemSnapshot;
  now?: number;
}

/**
 * One graded retrieval attempt (review activity, or any prompt that tests one item).
 *
 * Updates memory, and nothing else. A review is never evidence of ability, assisted or not:
 * the scheduler keeps review success near 90 % by design, so the outcome says nothing about
 * level (see REVIEWS_MOVE_ABILITY in params). `assisted` still matters: an assisted success
 * does not count as a recall, does not clear doubt, and does not repair an error.
 */
export function review(input: ReviewInput): NewEvent[] {
  const { state, itemId } = input;
  const lang = state.lang;
  const events: NewEvent[] = [];
  if (!state.items.has(itemId)) {
    const kind = itemKindOf(itemId);
    const source: ItemSource =
      input.source ?? (kind === 'script' || kind === 'sound' ? 'script' : 'frequency');
    events.push(
      clean({ type: 'item.introduced' as const, lang, itemId, source, snapshot: input.snapshot }),
    );
  }
  events.push(
    clean({
      type: 'item.review' as const,
      lang,
      itemId,
      prompt: input.prompt,
      skill: input.skill,
      rating: input.rating,
      ms: safeMs(input.ms),
      assisted: !!input.assisted,
      activityId: input.activityId,
    }),
  );
  return stamp(events, input.now);
}

/** One trial of a script drill: recognise, hear, read aloud or trace one symbol. */
export function scriptTrial(input: {
  state: LearnerState;
  unitId: string;
  prompt: 'recognize' | 'listen' | 'read-aloud' | 'trace';
  correct: boolean;
  ms: number;
  assisted?: boolean;
  activityId?: string;
  now?: number;
}): NewEvent[] {
  return review({
    state: input.state,
    itemId: input.unitId,
    prompt: input.prompt,
    skill: PROMPT_SKILL[input.prompt],
    rating: grade({ correct: input.correct, assisted: input.assisted }),
    ms: input.ms,
    assisted: !!input.assisted,
    activityId: input.activityId,
    source: 'script',
    now: input.now,
  });
}

/* ─────────────────────────────── language strand ───────────────────────────── */

/**
 * A perception drill ended. The whole block is ONE memory observation for the contrast (dozens
 * of two-way trials in three minutes are not dozens of independent reviews): ≥ 85 % correct is
 * a pass, ≥ 70 % a hard pass, below that a fail. Perception drills train the ear; they are not
 * read as evidence of listening ability.
 */
export function perceptionFinished(input: {
  plan: ActivityPlan;
  state: LearnerState;
  trials: Array<{ correct: boolean; ms?: number }>;
  ms: number;
  completed: boolean;
  now?: number;
}): NewEvent[] {
  const { plan, state, trials } = input;
  const events: NewEvent[] = [];
  const soundId = plan.seed.soundId;
  if (soundId && trials.length >= 4) {
    const accuracy = trials.filter((t) => t.correct).length / trials.length;
    const timed = trials.filter((t) => Number.isFinite(t.ms));
    const meanMs =
      timed.length > 0 ? timed.reduce((sum, t) => sum + (t.ms ?? 0), 0) / timed.length : 0;
    if (!state.items.has(soundId))
      events.push({ type: 'item.introduced', lang: plan.lang, itemId: soundId, source: 'script' });
    events.push({
      type: 'item.review',
      lang: plan.lang,
      itemId: soundId,
      prompt: 'listen',
      skill: 'listening',
      rating: accuracy >= 0.85 ? 3 : accuracy >= 0.7 ? 2 : 1,
      ms: safeMs(meanMs),
      assisted: false,
      activityId: plan.id,
    });
  }
  events.push(completedEvent(plan, input));
  return stamp(events, input.now);
}

/** Any activity that has no outcome beyond its trials: review, script, feedback (after their per-item helpers). */
export function activityFinished(input: {
  plan: ActivityPlan;
  ms: number;
  completed: boolean;
  now?: number;
}): NewEvent[] {
  return stamp([completedEvent(input.plan, input)], input.now);
}

/* ───────────────────────────── input & fluency texts ───────────────────────── */

export interface TextOutcome {
  plan: ActivityPlan;
  state: LearnerState;
  /** The text as shown (tokens resolved to item ids). */
  sentences: Sentence[];
  /** Item ids the learner tapped for a gloss. */
  lookedUp?: string[];
  /** How the learner took the text in. */
  mode: 'read' | 'listen';
  ms: number;
  completed: boolean;
  /** Coverage the checker verified for this text. */
  coverage?: number;
  /**
   * The language's lexicon. Optional, but with it a text read without lookups and understood
   * (every comprehension answer right) raises our confidence in the words we had only assumed
   * the learner knew — which is how a placement that was too cautious gets corrected.
   */
  lexicon?: LexEntry[];
  now?: number;
}

function textEvents(
  input: TextOutcome,
  introduceNew: boolean,
  understood = false,
): { events: NewEvent[]; introduced: Set<string> } {
  const { plan, state, sentences, mode } = input;
  const lang = plan.lang;
  const events: NewEvent[] = [];
  const lookedUp = new Set(input.lookedUp ?? []);

  // Everything that appeared, by primary item id, with the token that carried it.
  const appeared = new Map<
    string,
    { surface: string; rom?: string; gloss?: string; tapped: boolean; known: boolean }
  >();
  const anyId = new Set<string>();
  for (const sentence of sentences) {
    for (const token of sentence.tokens) {
      if (!token.isWord) continue;
      for (const id of token.itemIds) anyId.add(id);
      const primary = token.itemIds.find((id) => lookedUp.has(id)) ?? token.itemIds[0];
      if (!primary) continue;
      const tapped = token.itemIds.some((id) => lookedUp.has(id));
      const seen = appeared.get(primary);
      if (seen) {
        seen.tapped = seen.tapped || tapped;
        seen.known = seen.known || token.known;
      } else {
        appeared.set(primary, {
          surface: token.surface,
          rom: token.rom,
          gloss: token.gloss,
          tapped,
          known: token.known,
        });
      }
    }
  }

  // New items of the plan: introduced if the learner got through the text, or actually met them.
  const introduced = new Set<string>();
  if (introduceNew) {
    const source: ItemSource =
      plan.kind === 'culture' ? 'culture' : plan.kind === 'task' ? 'task' : 'story';
    const planned: Array<[string, ItemSource]> = plan.newItemIds.map((id) => [
      id,
      itemKindOf(id) === 'slang' ? 'slang' : source,
    ]);
    for (const id of plan.seed.grammarIds ?? []) planned.push([id, source]);
    if (plan.seed.slangId) planned.push([plan.seed.slangId, 'slang']);
    for (const [id, itemSource] of planned) {
      if (state.items.has(id) || introduced.has(id)) continue;
      if (!input.completed && !anyId.has(id)) continue;
      introduced.add(id);
      events.push({ type: 'item.introduced', lang, itemId: id, source: itemSource });
    }
  }

  const recycled = new Set(plan.reviewItemIds);
  for (const [id, token] of appeared) {
    if (introduced.has(id)) continue; // the introduction is the meeting
    const tracked = state.items.get(id);
    if (!tracked) {
      // Not tracked: only a lookup tells us something, and it starts tracking the word.
      if (token.tapped) {
        const snapshot = token.gloss
          ? clean({ text: token.surface, rom: token.rom, en: token.gloss })
          : undefined;
        events.push(
          clean({
            type: 'item.introduced' as const,
            lang,
            itemId: id,
            source: 'lookup' as const,
            snapshot,
          }),
        );
      }
      continue;
    }
    // Known words read without a lookup carry no news; everything else is an encounter.
    if (token.tapped || tracked.stage !== 'known' || recycled.has(id)) {
      events.push({
        type: 'item.encounter',
        lang,
        itemId: id,
        mode,
        lookedUp: token.tapped,
        activityId: plan.id,
      });
    }
  }
  // Lookups of words that are not in the text itself (e.g. tapped in a title) still count.
  for (const id of lookedUp) {
    if (appeared.has(id) || introduced.has(id) || anyId.has(id)) continue;
    if (state.items.has(id))
      events.push({
        type: 'item.encounter',
        lang,
        itemId: id,
        mode,
        lookedUp: true,
        activityId: plan.id,
      });
    else events.push({ type: 'item.introduced', lang, itemId: id, source: 'lookup' });
  }

  // Words we do not track, shown as known, read without a lookup in a text that was understood:
  // the hardest few are recorded, as evidence that the assumption held.
  if (understood && input.lexicon) {
    const ranks = lexIndex(input.lexicon);
    const held: Array<{ id: string; rank: number }> = [];
    for (const [id, token] of appeared) {
      if (token.tapped || !token.known || state.items.has(id) || introduced.has(id)) continue;
      const entry = ranks.get(id);
      if (entry && itemKindOf(id) === 'lex') held.push({ id, rank: entry.rank });
    }
    held.sort((a, b) => b.rank - a.rank || (a.id < b.id ? -1 : 1));
    for (const { id } of held.slice(0, READ_EVIDENCE_WORDS)) {
      events.push({
        type: 'item.encounter',
        lang,
        itemId: id,
        mode,
        lookedUp: false,
        activityId: plan.id,
      });
    }
  }
  return { events, introduced };
}

/**
 * A story, culture note or speed-read ended. Emits: introductions for the plan's new items,
 * encounters (with lookups) for tracked items, ability evidence for each comprehension answer,
 * and the activity record.
 *
 * `answers` must hold FIRST attempts only. Fluency-strand texts (speedread) take no answers as
 * evidence: the material is known by design.
 */
export function storyFinished(
  input: TextOutcome & {
    answers?: Array<{ skill: 'listening' | 'reading'; b: number; correct: boolean }>;
  },
): NewEvent[] {
  const { plan } = input;
  const isInput = plan.kind === 'story' || plan.kind === 'culture';
  const answers = input.answers ?? [];
  const understood =
    isInput && input.completed && answers.length > 0 && answers.every((a) => a.correct);
  const { events } = textEvents(input, isInput, understood);
  if (isInput) {
    for (const answer of answers) {
      if (!Number.isFinite(answer.b)) continue;
      events.push({
        type: 'ability.evidence',
        lang: plan.lang,
        skill: answer.skill === 'listening' ? 'listening' : 'reading',
        b: answer.b,
        score: answer.correct ? 1 : 0,
        weight: W_COMPREHENSION,
        origin: 'comprehension',
        activityId: plan.id,
      });
    }
  }
  events.push(
    completedEvent(
      plan,
      input,
      clean({
        coverage: Number.isFinite(input.coverage) ? clamp01(input.coverage!) : undefined,
        cultureId: plan.seed.cultureId,
      }),
    ),
  );
  return stamp(events, input.now);
}

/**
 * A retell or shadowing round ended. Counts the meetings with tracked items and the time.
 * Fluency work is on known material, so it is never read as ability evidence.
 */
export function fluencyFinished(
  input: Omit<TextOutcome, 'mode'> & { mode?: 'read' | 'listen' },
): NewEvent[] {
  const { plan } = input;
  const mode = input.mode ?? (plan.kind === 'shadow' ? 'listen' : 'read');
  const { events } = textEvents({ ...input, mode }, false);
  events.push(
    completedEvent(
      plan,
      input,
      clean({
        taskId: plan.seed.taskId,
        // A retold conversation is the same variation again, on purpose (rule 8).
        variationId: plan.seed.taskId ? plan.seed.variationId : undefined,
        coverage: Number.isFinite(input.coverage) ? clamp01(input.coverage!) : undefined,
      }),
    ),
  );
  return stamp(events, input.now);
}

/* ─────────────────────────────────── output ────────────────────────────────── */

export interface TaskOutcome {
  plan: ActivityPlan;
  state: LearnerState;
  /** The scenario that was played (its CEFR tag sets the difficulty of the goal). */
  task: { id: string; cefr: string };
  /**
   * The variation that was played. Defaults to the one the plan asked for
   * (`plan.seed.variationId`); pass `null` when the base scenario was played instead.
   */
  variationId?: string | null;
  /** Result of Tutor.debrief(); omit if the learner left before there was anything to analyse. */
  debrief?: {
    goalMet: boolean;
    errors: Array<Omit<LearnerError, 'id' | 'ts' | 'repaired'>>;
    level: number;
    confidence: number;
  };
  /** Whether the learner spoke or typed. */
  skill: 'speaking' | 'writing';
  /** Objective measures of the learner's side of the conversation. */
  measures?: ProductionMeasures;
  tutorTokens: number;
  learnerTokens: number;
  ms: number;
  completed: boolean;
  /**
   * The learner had help on the way to the goal: a hint, the phrase list or a translation.
   * Everything else is recorded as usual, but the goal is then not counted as evidence of
   * ability (PLAN §4: only unassisted attempts move ability). Defaults to false.
   */
  assisted?: boolean;
  now?: number;
}

/**
 * A task ended. Emits (rule 7): up to three of the learner's errors, each tied to a schedulable
 * item; the rubric grade of their production; evidence from reaching or missing the real-world
 * goal (only if the task ran to its end, and only if the learner had no help); and the activity
 * record.
 */
export function taskFinished(input: TaskOutcome): NewEvent[] {
  const { plan, state, task, debrief, skill } = input;
  const lang = plan.lang;
  const events: NewEvent[] = [];
  const introduced = new Set<string>();

  // Chunks and grammar the task was built around count as met once the task has run its course.
  if (input.completed) {
    for (const id of [...plan.newItemIds, ...(plan.seed.grammarIds ?? [])]) {
      if (state.items.has(id) || introduced.has(id)) continue;
      introduced.add(id);
      events.push({ type: 'item.introduced', lang, itemId: id, source: 'task' });
    }
  }

  if (debrief) {
    for (const error of debrief.errors.slice(0, 3)) {
      if (!error.corrected || !error.said) continue;
      const itemId = error.itemId ?? errorItemId(lang, error.corrected);
      if (!state.items.has(itemId) && !introduced.has(itemId)) {
        introduced.add(itemId);
        const snapshot = error.itemId
          ? undefined
          : { text: error.corrected, en: error.note || error.corrected };
        events.push(
          clean({
            type: 'item.introduced' as const,
            lang,
            itemId,
            source: 'error' as const,
            snapshot,
          }),
        );
      }
      const logged: NewEvent<ErrorLoggedEvent> = {
        type: 'error.logged',
        lang,
        said: error.said,
        corrected: error.corrected,
        note: error.note,
        category: error.category,
        itemId,
        skill,
        activityId: plan.id,
      };
      events.push(logged);
    }
    if (
      input.measures &&
      input.measures.tokens >= PRODUCTION_MIN_TOKENS &&
      Number.isFinite(debrief.level)
    ) {
      events.push({
        type: 'production.scored',
        lang,
        skill,
        level: debrief.level,
        confidence: clamp01(debrief.confidence),
        measures: input.measures,
        taskId: task.id,
        activityId: plan.id,
      });
    }
    // A repeated task (fluency strand) is known material, and a goal reached with help says
    // little about what the learner can do alone: neither is evidence.
    if (input.completed && plan.kind === 'task' && input.assisted !== true) {
      const b = cefrToB(task.cefr);
      const score = debrief.goalMet ? 1 : 0;
      events.push({
        type: 'ability.evidence',
        lang,
        skill,
        b,
        score,
        weight: W_TASK_GOAL,
        origin: 'task',
        activityId: plan.id,
      });
      events.push({
        type: 'ability.evidence',
        lang,
        skill: skill === 'speaking' ? 'listening' : 'reading',
        b,
        score,
        weight: W_TASK_GOAL_RECEPTIVE,
        origin: 'task',
        activityId: plan.id,
      });
    }
  }

  events.push(
    completedEvent(
      plan,
      input,
      clean({
        tutorTokens: Number.isFinite(input.tutorTokens)
          ? Math.max(0, Math.round(input.tutorTokens))
          : undefined,
        learnerTokens: Number.isFinite(input.learnerTokens)
          ? Math.max(0, Math.round(input.learnerTokens))
          : undefined,
        taskId: task.id,
        variationId:
          (input.variationId === undefined ? plan.seed.variationId : input.variationId) ||
          undefined,
        goalMet: debrief ? debrief.goalMet : undefined,
      }),
    ),
  );
  return stamp(events, input.now);
}

/**
 * One retry in the feedback activity. A self-repair after a prompt is an unassisted success
 * (and counts as the error being repaired); a retry after the form was modelled is assisted.
 */
export function feedbackRetry(input: {
  state: LearnerState;
  error: LearnerError & { skill?: 'speaking' | 'writing' };
  move: 'prompt' | 'model';
  correct: boolean;
  /** A near miss (typo-level). */
  close?: boolean;
  ms: number;
  /** An extra hint was used on top of the move. */
  assisted?: boolean;
  skill?: 'speaking' | 'writing';
  activityId?: string;
  now?: number;
}): NewEvent[] {
  const { state, error } = input;
  const skill = input.skill ?? error.skill ?? 'writing';
  const assisted = input.move === 'model' || !!input.assisted;
  const itemId = error.itemId ?? errorItemId(state.lang, error.corrected);
  return review({
    state,
    itemId,
    prompt: skill === 'speaking' ? 'speak' : 'produce',
    skill,
    rating: grade({ correct: input.correct, close: input.close, assisted }),
    ms: input.ms,
    assisted,
    activityId: input.activityId,
    source: 'error',
    snapshot: error.itemId
      ? undefined
      : { text: error.corrected, en: error.note || error.corrected },
    now: input.now,
  });
}

/* ───────────────────────────────── checkpoint ──────────────────────────────── */

export interface CheckpointOutcome {
  plan: ActivityPlan;
  state: LearnerState;
  /** Yes/no answers: real words (with their frequency rank, and item id if they have one) and pseudowords. */
  vocab: Array<{ real: boolean; yes: boolean; rank?: number; itemId?: string }>;
  /**
   * Elicited imitation: difficulty of each sentence and the share of it given back correctly.
   * `mode` says how the learner answered: 'spoken' (the default) is evidence of listening and
   * speaking; 'typed' (no microphone) is evidence of listening and writing.
   */
  imitation?: Array<{ b: number; score: number; mode?: 'spoken' | 'typed' }>;
  /** The timed speaking (or typed) prompt, rubric-graded. */
  production?: {
    skill: 'speaking' | 'writing';
    level: number;
    confidence: number;
    measures: ProductionMeasures;
  };
  ms: number;
  completed: boolean;
  now?: number;
}

/** Corrected-for-guessing summary of a yes/no vocabulary test. */
export function scoreVocabTest(vocab: CheckpointOutcome['vocab']): {
  vocabEstimate: number;
  falseAlarmRate: number;
  /** Credit for each "yes" on a real word after the false-alarm correction, 0..1. */
  yesCredit: number;
  /** How far to trust the test, 0..1. */
  reliability: number;
} {
  const real = vocab.filter((v) => v.real);
  const pseudo = vocab.filter((v) => !v.real);
  const hitRate = real.length > 0 ? real.filter((v) => v.yes).length / real.length : 0;
  const falseAlarmRate = pseudo.length > 0 ? pseudo.filter((v) => v.yes).length / pseudo.length : 0;
  // Classic correction: true rate = (h − f) / (1 − f); spread over the "yes" answers as partial credit.
  const corrected =
    falseAlarmRate >= 1 ? 0 : Math.max(0, (hitRate - falseAlarmRate) / (1 - falseAlarmRate));
  const yesCredit = hitRate > 0 ? clamp01(corrected / hitRate) : 0;
  const reliability =
    falseAlarmRate > CHECKPOINT_MAX_FALSE_ALARMS ? 0.2 : Math.pow(1 - falseAlarmRate, 2);

  // Vocabulary size: each sampled word stands for the stretch of the frequency list around it.
  const ranked = real
    .filter((v) => typeof v.rank === 'number' && v.rank >= 1)
    .sort((a, b) => a.rank! - b.rank!);
  let estimate = 0;
  for (let i = 0; i < ranked.length; i++) {
    const rank = ranked[i]!.rank!;
    const lower = i === 0 ? 0 : (ranked[i - 1]!.rank! + rank) / 2;
    const upper =
      i === ranked.length - 1 ? rank + (rank - lower) : (rank + ranked[i + 1]!.rank!) / 2;
    if (ranked[i]!.yes) estimate += (upper - lower) * yesCredit;
  }
  return { vocabEstimate: Math.round(estimate), falseAlarmRate, yesCredit, reliability };
}

/**
 * The periodic calibration check ended. Its items are the highest-weight evidence the score
 * gets: yes/no vocabulary (corrected by the pseudoword false-alarm rate) for reading, elicited
 * imitation for listening and speaking (listening and writing when the sentence was typed back),
 * and the rubric grade of the timed prompt.
 */
export function checkpointFinished(input: CheckpointOutcome): NewEvent[] {
  const { plan, state } = input;
  const lang = plan.lang;
  const events: NewEvent[] = [];
  const test = scoreVocabTest(input.vocab);
  const enough = input.vocab.length >= CHECKPOINT_MIN_VOCAB_ITEMS;

  if (enough) {
    for (const word of input.vocab) {
      if (!word.real || typeof word.rank !== 'number' || word.rank < 1) continue;
      events.push({
        type: 'ability.evidence',
        lang,
        skill: 'reading',
        b: rankToB(word.rank),
        score: word.yes ? Math.round(test.yesCredit * 1000) / 1000 : 0,
        weight: Math.round(W_CHECKPOINT_VOCAB * test.reliability * 1000) / 1000,
        origin: 'checkpoint',
        // Marks the observation as word-level. A word without an id gets a placeholder that
        // names its rank; it never becomes an item.
        itemId: word.itemId ?? `lex:${lang}:~rank${Math.round(word.rank)}|other`,
        activityId: plan.id,
      });
    }
  }
  const imitation = (input.imitation ?? []).filter(
    (s) => Number.isFinite(s.b) && Number.isFinite(s.score),
  );
  for (const sentence of imitation) {
    // Hearing a sentence and giving it back shows it was understood, and that it could be
    // produced — aloud or in writing, whichever the learner did. Typing says nothing of speaking.
    const productive = sentence.mode === 'typed' ? 'writing' : 'speaking';
    for (const skill of ['listening', productive] as const) {
      events.push({
        type: 'ability.evidence',
        lang,
        skill,
        b: sentence.b,
        score: clamp01(sentence.score),
        weight: W_CHECKPOINT_IMITATION,
        origin: 'checkpoint',
        activityId: plan.id,
      });
    }
  }
  if (input.production && input.production.measures.tokens >= PRODUCTION_MIN_TOKENS) {
    events.push({
      type: 'production.scored',
      lang,
      skill: input.production.skill,
      level: input.production.level,
      confidence: clamp01(input.production.confidence),
      measures: input.production.measures,
      activityId: plan.id,
    });
  }
  events.push(completedEvent(plan, input));
  if (enough) {
    const meanImitation =
      imitation.length > 0
        ? imitation.reduce((sum, s) => sum + clamp01(s.score), 0) / imitation.length
        : undefined;
    events.push(
      clean({
        type: 'checkpoint.completed' as const,
        lang,
        vocabEstimate: test.vocabEstimate,
        falseAlarmRate: Math.round(test.falseAlarmRate * 1000) / 1000,
        imitation:
          meanImitation === undefined ? undefined : Math.round(meanImitation * 1000) / 1000,
        atStudyMs: state.fluency.studyMs + safeMs(input.ms),
      }),
    );
  }
  return stamp(events, input.now);
}

/* ─────────────────────────── real-world encounters (rule 13) ───────────────── */

/**
 * The learner looked a word up in the dictionary. A new word enters the learner model; a
 * tracked one is marked as "not known right now" and brought forward for review.
 */
export function dictionaryLookup(input: {
  state: LearnerState;
  itemId: string;
  snapshot?: ItemSnapshot;
  now?: number;
}): NewEvent[] {
  const { state, itemId } = input;
  const lang = state.lang;
  if (state.items.has(itemId)) {
    return stamp(
      [{ type: 'item.encounter', lang, itemId, mode: 'read', lookedUp: true }],
      input.now,
    );
  }
  return stamp(
    [
      clean({
        type: 'item.introduced' as const,
        lang,
        itemId,
        source: 'lookup' as const,
        snapshot: input.snapshot,
      }),
    ],
    input.now,
  );
}

/**
 * The learner kept words from a camera capture. Each new word is introduced with a snapshot
 * (so every device can show it even if it is not in the packs); words already tracked get a
 * plain encounter. Pass only the candidates the learner chose to keep.
 */
export function lensCapture(input: {
  state: LearnerState;
  mode: 'text' | 'object';
  items: Array<{ itemId: string; snapshot: ItemSnapshot }>;
  now?: number;
}): NewEvent[] {
  const { state, mode } = input;
  const lang = state.lang;
  const events: NewEvent[] = [];
  const ids: string[] = [];
  for (const { itemId, snapshot } of input.items) {
    if (ids.includes(itemId)) continue;
    ids.push(itemId);
    if (state.items.has(itemId))
      events.push({ type: 'item.encounter', lang, itemId, mode: 'read', lookedUp: false });
    else
      events.push({
        type: 'item.introduced',
        lang,
        itemId,
        source: mode === 'text' ? 'lens-text' : 'lens-object',
        snapshot,
      });
  }
  if (ids.length === 0) return [];
  events.push({ type: 'lens.captured', lang, mode, itemIds: ids });
  return stamp(events, input.now);
}

/* ─────────────────────────────────── profile ───────────────────────────────── */

export function setActiveLang(lang: LangCode, now?: number): NewEvent[] {
  return stamp([{ type: 'profile.set', lang: null, key: 'activeLang', value: lang }], now);
}

export function setReason(reason: string, now?: number): NewEvent[] {
  return stamp([{ type: 'profile.set', lang: null, key: 'reason', value: reason.trim() }], now);
}

export function setInterests(interests: string[], now?: number): NewEvent[] {
  const tags = [...new Set(interests.map((tag) => tag.trim()).filter(Boolean))];
  return stamp([{ type: 'profile.set', lang: null, key: 'interests', value: tags }], now);
}

export function setWeeklyGoalDays(days: number, now?: number): NewEvent[] {
  const value = Math.min(7, Math.max(3, Math.round(days)));
  return stamp([{ type: 'profile.set', lang: null, key: 'weeklyGoalDays', value }], now);
}

/** Accessibility preferences are written whole: pass the current preferences and the change. */
export function setA11y(current: A11yPrefs, change: Partial<A11yPrefs>, now?: number): NewEvent[] {
  return stamp(
    [
      {
        type: 'profile.set',
        lang: null,
        key: 'a11y',
        value: sanitizeA11y({ ...current, ...change }, current),
      },
    ],
    now,
  );
}

/** The self-reported starting level for one language. (engine.placementEvents writes this too.) */
export function setStartedLevel(lang: LangCode, level: string, now?: number): NewEvent[] {
  return stamp(
    [
      {
        type: 'profile.set',
        lang,
        key: 'startedLevel',
        value: isStartedLevel(level) ? level : 'new',
      },
    ],
    now,
  );
}
