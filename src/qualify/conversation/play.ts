/**
 * Play the scripted conversations through the REAL tutor with the model under test.
 *
 * For each conversation of a language's script file:
 *   1. a learner is placed at the conversation's level with the app's own engine;
 *   2. the tutor realises the pack task (the model writes the opening line);
 *   3. each scripted learner turn goes through `tutor.taskTurn`, exactly as the app sends it;
 *   4. after the goodbye, `tutor.debrief` looks back over the whole conversation;
 *   5. everything the tutor did is checked against the script's truth (./checks.ts).
 *
 * The item's score is the automatic half of the conversation score. The read half is added
 * later, from readers' judgements of the stored lines (./score.ts, ./sheet.ts).
 *
 * The tutor and the engine are handed in (`ExamDeps.conversation`), never imported here: the
 * in-app model check must not pull the whole tutor in, and tests play with a scripted tutor.
 */
import type { ActivityPlan, LearnerContext, TaskContent, TaskDebrief, TaskTurnResult } from '@/contracts/activity';
import type { ContentRepo, LexEntry, TaskScenario } from '@/contracts/content';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LearnEvent, LearnerState } from '@/contracts/learner';
import { ModelError } from '@/contracts/model';
import type { ChatMessage, TutorModel } from '@/contracts/model';
import type { Engine, LanguageTools, TutorDeps } from '@/contracts/services';
import type { Bank } from '../bank';
import { clip } from '../text';
import { playScenario, talkBudget } from '../tutor-seam';
import type { ExamItem, ItemOutcome, RunContext } from '../types';
import { gradeConversation } from './checks';
import type { ConversationRecord, ReportedError, TutorLine } from './checks';
import { kindOf } from './script';
import type { Conversation, ConversationFile, ConversationLevel } from './script';
import { automaticScore } from './score';
import type { ConversationDetail } from './score';

/** The part of the tutor the test plays against. `createTutor` from '@/tutor' fits. */
export interface ConversationTutor {
  realise(plan: ActivityPlan, state: LearnerState, context: LearnerContext): Promise<unknown>;
  taskTurn(input: { task: TaskContent; history: ChatMessage[]; learnerSaid: string; state: LearnerState; context: LearnerContext; signal?: AbortSignal }): Promise<TaskTurnResult>;
  debrief(input: { task: TaskContent; history: ChatMessage[]; state: LearnerState; context: LearnerContext; spoken?: boolean }): Promise<TaskDebrief>;
}

/** Time limits on the tutor's bookkeeping, as `createTutor` takes them. */
export type TutorLimits = Partial<Record<'stateMs' | 'judgeMs' | 'factRepairMs' | 'spellMs' | 'debriefMs' | 'gradeMs', number>>;

/**
 * In the app the tutor never keeps the learner waiting on bookkeeping: a goal check that takes
 * more than a few seconds is dropped. That is a matter of the learner's hardware, and the exam
 * keeps speed apart from ability — so the test gives the tutor time. With `appLimits` it runs
 * with the app's own limits instead: what a learner would see on this very server.
 */
export const PATIENT_LIMITS: Required<TutorLimits> = { stateMs: 60_000, judgeMs: 60_000, factRepairMs: 60_000, spellMs: 30_000, debriefMs: 300_000, gradeMs: 120_000 };

export interface ConversationDeps {
  engine: Engine;
  /** `createTutor` from '@/tutor' (or a stand-in, in tests). */
  createTutor(deps: TutorDeps, options?: { now?: () => number; limits?: TutorLimits }): ConversationTutor;
  /** The scripted learner for a language, already checked (`parseConversationFile`); undefined when there is none yet. */
  scripts(lang: LangCode): ConversationFile | undefined;
  /**
   * The content the conversations are played on, when it is not the paper's. The scripts' truth
   * labels are step numbers of the tasks as they were when the scripts were checked, while the
   * paper stays on the content every model sat, so the two can be frozen at different commits.
   */
  content?: ContentRepo;
  tools?: LanguageTools;
  /** Use the app's own time limits on the tutor's bookkeeping (see `PATIENT_LIMITS`). */
  appLimits?: boolean;
  now?: () => number;
}

/** A conversation takes many calls: its item may run this many times longer than an ordinary one. */
export const CONVERSATION_TIMEOUT_FACTOR = 5;

/** Where a learner placed at each level starts on the ability scale is the engine's business; this is the label it is given. */
const SELF_REPORT: Record<ConversationLevel, string> = { A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2' };

/* The plan of a task, as the engine's selector builds one (see the test that holds these to the engine's own parameters). */
export const PLAN = { coverage: [0.95, 1] as [number, number], metaTargetFrom: 3, vowellingFullBelow: 1.5, vowellingPartialBelow: 3, romanizationShownBelow: 1, romanizationOnTapBelow: 3, romanizationOnTapBelowZh: 4 };

export function taskPlan(lang: LangCode, task: TaskScenario, variation: string | undefined, level: number, turns: number): ActivityPlan {
  const info = LANGUAGES[lang];
  const romanization = info.romanization === 'none' ? 'off' : level < PLAN.romanizationShownBelow ? 'shown' : level < (lang === 'zh' ? PLAN.romanizationOnTapBelowZh : PLAN.romanizationOnTapBelow) ? 'on-tap' : 'off';
  const constraints: ActivityPlan['constraints'] = { coverage: PLAN.coverage, maxNewItems: 0, lengthTokens: lang === 'zh' ? 16 : 10, romanization, metaLanguage: level < PLAN.metaTargetFrom ? 'en' : 'target' };
  if (lang === 'ar') constraints.vowelling = level < PLAN.vowellingFullBelow ? 'full' : level < PLAN.vowellingPartialBelow ? 'partial' : 'none';
  return {
    id: `exam-conversation-${task.id}${variation ? `-${variation}` : ''}`,
    kind: 'task',
    strand: 'output',
    lang,
    reason: 'Model qualification: conversation test',
    // The turn budget is twice the minutes plus the number of steps: enough for every scripted turn.
    estMinutes: Math.ceil(turns / 2) + 1,
    level,
    reviewItemIds: [],
    newItemIds: [],
    needsModel: true,
    skills: ['writing', 'reading'],
    constraints,
    seed: { taskId: task.id, ...(variation ? { variationId: variation } : {}), ...(task.targetGrammar.length ? { grammarIds: task.targetGrammar } : {}) },
  };
}

/** A learner who has just placed themselves at a level, as the engine sees them. */
export function placedLearner(engine: Engine, lang: LangCode, level: ConversationLevel, lexicon: LexEntry[], now: number): { state: LearnerState; context: LearnerContext } {
  const events = engine.placementEvents({ lang, selfReport: SELF_REPORT[level] }).map((event, i) => ({ ...event, id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, ts: event.ts ?? now - 1000 + i, device: 'exam', v: 1 })) as LearnEvent[];
  const state = engine.reduce(lang, events, lexicon, now);
  return { state, context: engine.learnerContext(state, engine.profile(events), lexicon, now) };
}

const FATAL = new Set(['auth', 'quota', 'network', 'permission', 'model-not-found', 'aborted']);

function codeOf(error: unknown): string {
  if (error instanceof ModelError) return error.code;
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}

/** Errors that say the connection is broken (or the run was cancelled) stop the exam; anything else is the tutor failing a turn. */
function rethrowIfFatal(error: unknown, signal: AbortSignal | undefined): void {
  if (signal?.aborted || FATAL.has(codeOf(error))) throw error;
}

export interface PlayEnv {
  model: TutorModel;
  deps: ConversationDeps;
  tutorDeps: Omit<TutorDeps, 'model' | 'engine'>;
  lexicon: LexEntry[];
  signal?: AbortSignal;
  clock?: () => number;
}

/**
 * One conversation, start to finish. Returns what was said and decided; never throws for a
 * tutor that fails a turn (that turn has no line), only for a broken connection or a cancel.
 */
export async function playConversation(lang: LangCode, conversation: Conversation, task: TaskScenario, env: PlayEnv): Promise<{ record: ConversationRecord; scenario: TaskScenario }> {
  const now = env.deps.now ?? (() => Date.now());
  const clock = env.clock ?? (() => Date.now());
  const { state, context } = placedLearner(env.deps.engine, lang, conversation.level, env.lexicon, now());
  const tutor = env.deps.createTutor({ ...env.tutorDeps, model: env.model, engine: env.deps.engine }, { now, ...(env.deps.appLimits ? {} : { limits: PATIENT_LIMITS }) });
  const { scenario } = playScenario(task, conversation.variation);
  const plan = taskPlan(lang, task, conversation.variation, context.level, conversation.turns.length);

  let content: TaskContent;
  const startedOpening = clock();
  try {
    content = (await tutor.realise(plan, state, context)) as TaskContent;
  } catch (error) {
    rethrowIfFatal(error, env.signal);
    return { record: { lines: [], debrief: null, error: `opening: ${codeOf(error)} ${clip(String((error as Error)?.message ?? error), 160)}` }, scenario };
  }
  const openingWords = context.level < 2 ? 8 : context.level < 3 ? 12 : 16; // what the tutor asks of the model for a first line
  const lines: TutorLine[] = [{ n: 0, text: content.opening.text, ...(content.opening.en ? { en: content.opening.en } : {}), maxWords: openingWords, ms: Math.round(clock() - startedOpening) }];
  const history: ChatMessage[] = [{ role: 'assistant', content: content.opening.text }];

  for (const [index, turn] of conversation.turns.entries()) {
    const transcript = [...history.map((m) => ({ who: m.role === 'assistant' ? ('tutor' as const) : ('learner' as const), text: String(m.content) })), { who: 'learner' as const, text: turn.text }];
    const maxWords = talkBudget(lang, context.level, transcript).tokens;
    const line: TutorLine = { n: index + 1, learner: turn.text, text: '', maxWords, ...(turn.closing ? { closing: true } : {}) };
    const started = clock();
    try {
      const result = await tutor.taskTurn({ task: content, history: [...history], learnerSaid: turn.text, state, context, signal: env.signal });
      line.text = result.reply.text;
      if (result.reply.en) line.en = result.reply.en;
      line.ticks = scenario.successCriteria.map((_, i) => result.criteriaMet[i] === true);
      line.goalMet = result.goalMet;
      if (result.inflow?.recast.trim()) line.inflow = result.inflow.recast;
    } catch (error) {
      rethrowIfFatal(error, env.signal);
      line.error = codeOf(error);
    }
    line.ms = Math.round(clock() - started);
    lines.push(line);
    history.push({ role: 'user', content: turn.text });
    if (line.text.trim()) history.push({ role: 'assistant', content: line.text });
  }

  let debrief: ConversationRecord['debrief'] = null;
  let failure: string | undefined;
  try {
    const out = await tutor.debrief({ task: content, history, state, context, spoken: false });
    const errors: ReportedError[] = out.errors.map((e) => ({ said: e.said, corrected: e.corrected, category: e.category }));
    debrief = { goalMet: out.goalMet, ...(out.criteriaMet ? { criteriaMet: out.criteriaMet } : {}), errors, ...(out.wentWell ? { wentWell: clip(out.wentWell, 200) } : {}) };
  } catch (error) {
    rethrowIfFatal(error, env.signal);
    failure = `debrief: ${codeOf(error)}`;
  }
  return { record: { lines, debrief, ...(failure ? { error: failure } : {}) }, scenario };
}

/** Rough number of model calls in a conversation: the opening, each turn (with its goal checks), and the look back. */
export function callsOf(conversation: Conversation): number {
  return 2 + Math.round(conversation.turns.length * 1.6) + 4;
}

export const conversationItemId = (lang: LangCode, id: string): string => `conversation:${lang}:${id}`;

/** The exam items of a language's script file: one per conversation. */
export function conversationExamItems(bank: Bank, file: ConversationFile): ExamItem[] {
  const lang = bank.lang;
  if (file.lang !== lang) return [];
  return file.conversations.flatMap((conversation): ExamItem[] => {
    const task = bank.tasks.find((t) => t.id === conversation.task);
    if (!task) return [];
    return [
      {
        id: conversationItemId(lang, conversation.id),
        section: 'conversation',
        level: conversation.level,
        calls: callsOf(conversation),
        timeoutFactor: CONVERSATION_TIMEOUT_FACTOR,
        async run(ctx: RunContext): Promise<ItemOutcome> {
          const deps = ctx.deps.conversation;
          if (!deps) return { score: 0, skipped: true };
          const content = deps.content ?? ctx.deps.content;
          const tools = deps.tools ?? ctx.deps.tools;
          const played = deps.content ? (await deps.content.tasks(lang)).find((t) => t.id === conversation.task) : task;
          if (!played) return { score: 0, skipped: true };
          const { record, scenario } = await playConversation(lang, conversation, played, {
            model: ctx.model,
            deps,
            tutorDeps: { content, tools },
            lexicon: bank.lexicon,
            signal: ctx.signal,
            clock: ctx.clock,
          });
          const checks = await gradeConversation(lang, conversation, scenario, record, { lexicon: bank.lexicon, tools, content, farewells: file.farewells, opinionMarkers: file.opinionMarkers, latinWords: bank.latinWords });
          const detail: ConversationDetail = {
            script: conversation.id,
            revision: file.revision,
            task: task.id,
            ...(conversation.variation ? { variation: conversation.variation } : {}),
            kind: kindOf(scenario),
            title: task.title,
            steps: scenario.successCriteria,
            learner: conversation.turns.map((turn) => turn.text),
            record,
            checks,
          };
          const said = record.lines.filter((line) => line.text.trim()).length;
          return {
            score: record.lines.length ? automaticScore(checks.parts) : 0,
            detail: detail as unknown as Record<string, unknown>,
            metrics: { conduct: checks.parts.conduct, goals: checks.parts.goals, debrief: checks.parts.debrief, vocabulary: checks.vocabulary.score, lines: said, hint: checks.hint.ok ? 1 : 0 },
          };
        },
      },
    ];
  });
}
