/**
 * The checkpoint's arithmetic, kept apart from the screens so each path can be tested:
 * what the answers become (events, through the engine's `record` helpers), how one open answer
 * gets graded, and what the score's range will be once the events are in.
 */
import type {
  ActivityPlan,
  ContentRepo,
  Engine,
  EventStore,
  FluencySummary,
  LangCode,
  LearnEvent,
  LearnerContext,
  LearnerState,
  NewEvent,
  ProductionMeasures,
  Text,
  Tutor,
} from '@/contracts';
import { params, record } from '@/engine';

export interface VocabAnswer {
  text: string;
  real: boolean;
  yes: boolean;
  rank?: number;
  /** The lexicon item behind a real word, so the engine can tie the answer to it. */
  itemId?: string;
}

export interface ImitationAnswer {
  /** Difficulty of the sentence on the ability scale. */
  b: number;
  /** Share of the sentence that came back, 0..1. */
  score: number;
  /** Said aloud, or typed (dictation) because no microphone could be used. */
  mode: 'spoken' | 'typed';
}

export interface ProductionAnswer {
  skill: 'speaking' | 'writing';
  level: number;
  confidence: number;
  measures: ProductionMeasures;
}

export interface CheckpointAnswers {
  vocab: readonly VocabAnswer[];
  imitation: readonly ImitationAnswer[];
  production?: ProductionAnswer;
}

/**
 * Events for a finished (or abandoned) checkpoint, from `record.checkpointFinished`.
 *
 * Each real word goes in with its lexicon `itemId` (so the engine can tell an answer about a
 * word studied here from one about a word it had only assumed known), and each imitation
 * sentence with its `mode`: said aloud it is evidence of listening and speaking, typed back of
 * listening and writing. What counts as evidence is decided in the engine, not here.
 */
export function checkpointEvents(input: { plan: ActivityPlan; state: LearnerState; answers: CheckpointAnswers; ms: number; completed: boolean; now?: number }): NewEvent[] {
  const { answers } = input;
  const imitation = answers.imitation.filter((sentence) => Number.isFinite(sentence.b) && Number.isFinite(sentence.score));
  return record.checkpointFinished({
    plan: input.plan,
    state: input.state,
    vocab: answers.vocab.map((word) => ({ real: word.real, yes: word.yes, ...(word.rank !== undefined ? { rank: word.rank } : {}), ...(word.real && word.itemId ? { itemId: word.itemId } : {}) })),
    ...(imitation.length > 0 ? { imitation: imitation.map(({ b, score, mode }) => ({ b, score, mode })) } : {}),
    ...(answers.production ? { production: answers.production } : {}),
    ms: input.ms,
    completed: input.completed,
    now: input.now,
  });
}

/** Whether the yes/no part has enough answers to count as a checkpoint at all. */
export function enoughVocab(answers: readonly VocabAnswer[]): boolean {
  return answers.length >= params.CHECKPOINT_MIN_VOCAB_ITEMS;
}

/* ───────────────────────────── the open answer ───────────────────────────── */

export interface OpenAnswer {
  text: string;
  via: 'spoke' | 'typed';
  /** Recording length and pauses, when spoken. */
  speech?: { durationMs: number; pauseRatio?: number };
}

/**
 * Grade the open answer with the tutor's rubric (`tutor.gradeProduction`: two independent
 * passes over the one text, plus objective measures). Returns undefined when nothing usable came
 * back (no model connected, the model failed, or neither pass answered — confidence 0) — the
 * checkpoint then simply goes without this part.
 */
export async function gradeOpenAnswer(input: { tutor: Pick<Tutor, 'gradeProduction'>; lang: LangCode; prompt: Text; answer: OpenAnswer; state: LearnerState; context: LearnerContext; signal?: AbortSignal }): Promise<ProductionAnswer | undefined> {
  const { answer } = input;
  const spoken = answer.via === 'spoke';
  const skill = spoken ? 'speaking' : 'writing';
  const duration = answer.speech?.durationMs ?? 0;
  const graded = await input.tutor.gradeProduction({
    lang: input.lang,
    text: answer.text,
    prompt: input.prompt.en,
    skill,
    state: input.state,
    context: input.context,
    // Speaking time and pauses, so the measures include the rate.
    ...(spoken && duration >= 1000 ? { timing: { durationMs: duration, ...(typeof answer.speech?.pauseRatio === 'number' ? { pauseRatio: answer.speech.pauseRatio } : {}) } } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (!Number.isFinite(graded.level) || !(graded.confidence > 0)) return undefined;
  return { skill, level: graded.level, confidence: graded.confidence, measures: graded.measures };
}

/* ───────────────────────────── the range afterwards ───────────────────────────── */

export type ScoreRange = Pick<FluencySummary, 'score' | 'lo' | 'hi'>;

/**
 * What the fluency estimate will be once these events are in the log — worked out by replaying
 * the log plus the new events through the engine, without appending anything. Null if it could
 * not be worked out (the screen then makes no claim about numbers).
 */
export async function previewRange(services: { engine: Engine; events: EventStore; content: ContentRepo }, lang: LangCode, added: readonly NewEvent[], now: number = Date.now()): Promise<ScoreRange | null> {
  try {
    const [log, lexicon] = await Promise.all([services.events.all(lang), services.content.lexicon(lang)]);
    const provisional = added.map((event, i) => ({ ...event, id: `preview-${now}-${i}`, ts: event.ts ?? now + i, device: 'preview', v: 1 }) as LearnEvent);
    const { fluency } = services.engine.reduce(lang, [...log, ...provisional], lexicon, now + provisional.length + 1);
    if (![fluency.score, fluency.lo, fluency.hi].every(Number.isFinite)) return null;
    return { score: fluency.score, lo: fluency.lo, hi: fluency.hi };
  } catch {
    return null;
  }
}

export type Sharpening = 'sharper' | 'updated' | 'unchanged';

/** How to describe the change honestly: narrower band, a moved estimate, or nothing to report. */
export function describeChange(before: ScoreRange, after: ScoreRange | null): Sharpening {
  if (!after) return 'unchanged';
  const was = before.hi - before.lo;
  const is = after.hi - after.lo;
  if (was - is >= 1) return 'sharper';
  if (Math.abs(after.score - before.score) >= 1 || Math.abs(is - was) >= 1) return 'updated';
  return 'unchanged';
}
