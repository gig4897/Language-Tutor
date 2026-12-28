/**
 * The checkpoint's arithmetic, kept apart from the screens so each path can be tested:
 * what the answers become (events, through the engine's `record` helpers), how one open answer
 * gets graded, and what the score's range will be once the events are in.
 */
import { CEFR_LEVELS } from '@/contracts/languages';
import type {
  ActivityPlan,
  ChatMessage,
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
  TaskContent,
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
 * One adjustment: the helper reads every imitation sentence as evidence of listening AND
 * speaking. A sentence that was typed (no microphone) says nothing about speaking, so its
 * speaking evidence is left out here. The helper emits, per sentence and in order, one
 * listening and one speaking observation — the k-th speaking observation belongs to the k-th
 * sentence. See the team report for the requested `mode` field that would move this into the
 * engine.
 */
export function checkpointEvents(input: { plan: ActivityPlan; state: LearnerState; answers: CheckpointAnswers; ms: number; completed: boolean; now?: number }): NewEvent[] {
  const { answers } = input;
  const imitation = answers.imitation.filter((sentence) => Number.isFinite(sentence.b) && Number.isFinite(sentence.score));
  const events = record.checkpointFinished({
    plan: input.plan,
    state: input.state,
    vocab: answers.vocab.map((word) => ({ real: word.real, yes: word.yes, ...(word.rank !== undefined ? { rank: word.rank } : {}), ...(word.itemId ? { itemId: word.itemId } : {}) })),
    ...(imitation.length > 0 ? { imitation: imitation.map(({ b, score }) => ({ b, score })) } : {}),
    ...(answers.production ? { production: answers.production } : {}),
    ms: input.ms,
    completed: input.completed,
    now: input.now,
  });
  if (!imitation.some((sentence) => sentence.mode === 'typed')) return events;
  let spoken = 0;
  return events.filter((event) => {
    if (event.type !== 'ability.evidence' || event.origin !== 'checkpoint' || event.skill !== 'speaking') return true;
    const sentence = imitation[spoken++];
    return sentence?.mode !== 'typed';
  });
}

/** Whether the yes/no part has enough answers to count as a checkpoint at all. */
export function enoughVocab(answers: readonly VocabAnswer[]): boolean {
  return answers.length >= params.CHECKPOINT_MIN_VOCAB_ITEMS;
}

/* ───────────────────────────── the open answer ───────────────────────────── */

const cefrFor = (level: number): (typeof CEFR_LEVELS)[number] => CEFR_LEVELS[Math.min(CEFR_LEVELS.length - 1, Math.max(0, Math.floor(level) - 1))] ?? 'A1';

/**
 * The contract has no "grade this piece of free production" call yet, so the open answer is
 * handed to `tutor.debrief` dressed as a one-turn task: the prompt as the tutor's line, the
 * answer as the learner's. Only the rubric level, the graders' agreement and the measures are
 * used. Kept in one place so a dedicated tutor method can replace it.
 */
export function promptAsTask(lang: LangCode, prompt: Text, level: number): TaskContent {
  return {
    kind: 'task',
    scenario: {
      id: `task:${lang}:checkpoint-prompt`,
      title: 'Checkpoint: one open answer',
      cefr: cefrFor(level),
      canDo: prompt.en,
      setting: { country: 'ZZ', place: 'A short calibration check', scene: 'The learner answers one open prompt, alone, in their own words.' },
      learnerRole: 'A learner answering one open prompt',
      tutorRole: 'An examiner who asks one question and listens',
      goal: prompt.en,
      successCriteria: ['Answers the prompt in the target language'],
      tutorFacts: [],
      usefulChunks: [],
      targetGrammar: [],
      register: 'neutral',
    },
    opening: { text: prompt.text, en: prompt.en, tokens: [] },
    systemPrompt: `checkpoint-prompt:${prompt.en}`,
    maxTurns: 1,
  };
}

export interface OpenAnswer {
  text: string;
  via: 'spoke' | 'typed';
  /** Recording length and pauses, when spoken. */
  speech?: { durationMs: number; pauseRatio?: number };
}

/**
 * Grade the open answer. Returns undefined when nothing usable came back (no model connected,
 * the model failed, or the two grading passes could not be compared) — the checkpoint then
 * simply goes without this part.
 */
export async function gradeOpenAnswer(input: { tutor: Tutor; lang: LangCode; prompt: Text; answer: OpenAnswer; state: LearnerState; context: LearnerContext }): Promise<ProductionAnswer | undefined> {
  const { answer } = input;
  const spoken = answer.via === 'spoke';
  const history: ChatMessage[] = [
    { role: 'assistant', content: input.prompt.text },
    { role: 'user', content: answer.text },
  ];
  const duration = answer.speech?.durationMs ?? 0;
  const graded = await input.tutor.debrief({
    task: promptAsTask(input.lang, input.prompt, input.context.level),
    history,
    state: input.state,
    context: input.context,
    spoken,
    // Speaking time and pauses, so the tutor's measures include the rate.
    ...(spoken && duration >= 1000 ? { timing: { durationMs: duration, ...(typeof answer.speech?.pauseRatio === 'number' ? { pauseRatio: answer.speech.pauseRatio } : {}) } } : {}),
  });
  if (!Number.isFinite(graded.level) || !(graded.confidence > 0)) return undefined;
  return { skill: spoken ? 'speaking' : 'writing', level: graded.level, confidence: graded.confidence, measures: graded.measures };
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
