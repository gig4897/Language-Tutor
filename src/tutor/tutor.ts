/**
 * createTutor — the tutor brain. Turns the engine's plans into content with whatever model
 * the learner connected (or none), and makes that model obey the product rules:
 * coverage is verified in code, grammar/slang/culture come only from the packs, answers are
 * never handed over before an attempt, and conversations are never interrupted to correct.
 */
import type {
  ActivityContent,
  ActivityPlan,
  LangCode,
  LearnerContext,
  LearnerState,
  Sentence,
  TaskTurnResult,
  Tutor,
  TutorDeps,
} from '@/contracts';
import { romanizationFor } from '@/engine';
import { DEFAULT_LIMITS } from './ctx';
import type { Ctx, Limits } from './ctx';
import { debrief, gradeProduction } from './debrief';
import type { DebriefInput, DebriefResult } from './debrief';
import { TutorError } from './errors';
import { explain } from './explain';
import { lens } from './lens';
import { Packs } from './packs';
import { realiseCheckpoint, realisePerception, realiseScript } from './realise/drills';
import { realiseFeedback } from './realise/feedback';
import { realiseFluency } from './realise/fluency';
import { realiseReview } from './realise/review';
import { realiseTask } from './realise/task';
import { realiseText } from './realise/text';
import { taskTurn } from './task-turn';
import type { TurnInput } from './task-turn';
import { Annotator } from './text';
import type { RomanizationFor } from './text';

export interface TutorOptions {
  /** Clock, injectable for tests. */
  now?: () => number;
  /**
   * Per-item romanisation fading stamped on tokens (rule 10). Defaults to the engine's
   * `romanizationFor` without accessibility preferences; the app can pass
   * `(lang, item) => romanizationFor(lang, item, profile.a11y)` so "always show" also applies to
   * text built outside a plan (annotate, live task replies, lens).
   */
  romanizationFor?: RomanizationFor;
  /** Time limits, ms. Defaults are in `DEFAULT_LIMITS`; tests shorten them. */
  limits?: Partial<Limits>;
}

/**
 * The Tutor contract, with the richer debrief result this implementation returns and the
 * optional `onReplyEnd` signal on a task turn (the line is complete; bookkeeping follows).
 */
export interface TutorBrain extends Tutor {
  debrief(input: DebriefInput): Promise<DebriefResult>;
  taskTurn(input: TurnInput): Promise<TaskTurnResult>;
}

const REMEMBERED_ACTIVITIES = 24;

export function createTutor(deps: TutorDeps, options: TutorOptions = {}): TutorBrain {
  const now = options.now ?? Date.now;
  const packs = new Packs(deps.content);
  const ctx: Ctx = {
    // Read lazily so a caller that swaps `deps.model` (connect / disconnect) is picked up.
    get model() {
      return deps.model;
    },
    content: deps.content,
    tools: deps.tools,
    engine: deps.engine,
    packs,
    annotator: new Annotator(
      deps.tools,
      deps.engine,
      packs,
      now,
      options.romanizationFor ?? ((lang, item) => romanizationFor(lang, item)),
    ),
    now,
    limits: { ...DEFAULT_LIMITS, ...options.limits },
    realised: new Map(),
    taskProgress: new Map(),
    habits: { sealed: 0, spelledAsMeant: new Set(), unreadable: 0 },
  };

  const remember = (plan: ActivityPlan, content: ActivityContent) => {
    ctx.realised.delete(plan.id);
    ctx.realised.set(plan.id, content);
    while (ctx.realised.size > REMEMBERED_ACTIVITIES)
      ctx.realised.delete(ctx.realised.keys().next().value as string);
  };

  const build = (
    plan: ActivityPlan,
    state: LearnerState,
    context: LearnerContext,
    previous: ActivityContent | undefined,
  ): Promise<ActivityContent> => {
    switch (plan.kind) {
      case 'story':
      case 'culture':
      case 'speedread':
        return realiseText(ctx, plan, state, context);
      case 'review':
        return realiseReview(ctx, plan, state, context);
      case 'script':
        return realiseScript(ctx, plan, state);
      case 'perception':
        return realisePerception(ctx, plan);
      case 'task':
        return realiseTask(ctx, plan, state, context);
      case 'feedback':
        return realiseFeedback(ctx, plan, state, context, previous);
      case 'retell':
      case 'shadow':
        return realiseFluency(ctx, plan, state, context, previous);
      case 'checkpoint':
        return realiseCheckpoint(ctx, plan);
    }
  };

  return {
    async realise(plan, state, context, previous) {
      try {
        // The caller's copy of the earlier activity wins (it survives a page reload); this
        // session's own memory of it is the fallback.
        const earlier =
          previous ??
          (plan.seed.previousActivityId
            ? ctx.realised.get(plan.seed.previousActivityId)
            : undefined);
        const content = await build(plan, state, context, earlier);
        remember(plan, content);
        return content;
      } catch (error) {
        if (error instanceof TutorError) error.kind ??= plan.kind;
        throw error;
      }
    },
    taskTurn: (input) => taskTurn(ctx, input),
    debrief: (input) => debrief(ctx, input),
    gradeProduction: (input) => gradeProduction(ctx, input),
    lens: (input) => lens(ctx, input),
    annotate: (lang: LangCode, text: string, state: LearnerState, en?: string): Promise<Sentence> =>
      ctx.annotator.sentence(lang, text, state, { en }),
    explain: (input) => explain(ctx, input),
  };
}
