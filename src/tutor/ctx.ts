/** Runtime context shared by the realisers, plus the helpers that describe the learner to the model. */
import type { z } from 'zod';
import { LANGUAGES, ModelError } from '@/contracts';
import type {
  ActivityContent,
  ActivityPlan,
  ChatMessage,
  ContentRepo,
  Engine,
  LangCode,
  LanguageTools,
  LearnerContext,
  LearnerState,
  LexEntry,
  ScriptKind,
  TutorModel,
} from '@/contracts';
import { isAbort } from './errors';
import type { Packs } from './packs';
import { varietyOf } from './prompts/shared';
import type { Pitch } from './prompts/shared';
import type { Annotator } from './text';
import { kindOfId, uniq } from './util';

export interface Ctx {
  model: TutorModel | null;
  content: ContentRepo;
  tools: LanguageTools;
  engine: Engine;
  packs: Packs;
  annotator: Annotator;
  now: () => number;
  /** Content realised earlier in this session, by plan id — retell and repeat build on it. */
  realised: Map<string, ActivityContent>;
  limits: Limits;
  /** Goal steps met so far in the live task(s) of this session, so progress never goes backwards. */
  taskProgress: Map<string, TaskProgress>;
  /** What this session has learned about how the model writes its turns. */
  habits: TurnHabits;
}

export interface TurnHabits {
  /** Turns whose line was followed by its state block: a model that sends it and then does not was cut off. */
  sealed: number;
  /** Words no pack knows that a spelling repair left as they were (names, rare words): not asked about again. */
  spelledAsMeant: Set<string>;
  /**
   * Times a line that the packs could not read was asked for again and came back no more
   * readable. After a couple, the packs are the limit (a language they cover thinly), not the
   * model, and asking again stops.
   */
  unreadable: number;
}

/** What the tutor remembers about a live task between turns (this session only). */
export interface TaskProgress {
  /** Steps shown to have happened by a line of the conversation (sticky). */
  met: boolean[];
  learnerTurns: number;
  /** The last goal check could not finish in time: check again on the next turn. */
  judgeOwed?: boolean;
  /** How many goal checks have timed out in this task; after two we stop asking. */
  judgeTimeouts?: number;
}

/**
 * Time limits. The learner must never sit waiting on bookkeeping: a slow model loses the
 * goal check or part of the debrief, not the reply.
 */
export interface Limits {
  /** The state block behind a finished reply: past this the stream is dropped. */
  stateMs: number;
  /** Goal check after a turn whose state block was missing or unverified. */
  judgeMs: number;
  /** One cheap repair of a reply that contradicts a scenario fact, or that broke off mid-line. */
  factRepairMs: number;
  /** One spelling repair of a word in a reply that no pack knows. The reply never waits longer. */
  spellMs: number;
  /** Everything the debrief asks of the model, in total. */
  debriefMs: number;
  /** Both grading passes of `gradeProduction`, in total. */
  gradeMs: number;
}

export const DEFAULT_LIMITS: Limits = {
  stateMs: 6000,
  judgeMs: 4000,
  factRepairMs: 6000,
  spellMs: 2500,
  debriefMs: 60000,
  gradeMs: 30000,
};

/**
 * Run model work under a deadline. Resolves to undefined — and aborts the request, so a local
 * server is freed — when the time is up, the call fails, or the caller's own signal aborts
 * (callers that must propagate a user abort check their signal afterwards).
 */
export async function within<T>(
  ms: number,
  run: (signal: AbortSignal) => Promise<T>,
  outer?: AbortSignal,
): Promise<T | undefined> {
  if (outer?.aborted) return undefined;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: () => void = () => undefined;
  // Settles by itself on time-out or abort, so a model that ignores its signal cannot hold us.
  const stopped = new Promise<undefined>((resolve) => {
    stop = () => {
      controller.abort();
      resolve(undefined);
    };
    timer = setTimeout(stop, ms);
  });
  outer?.addEventListener('abort', stop, { once: true });
  try {
    return await Promise.race([run(controller.signal).catch(() => undefined), stopped]);
  } finally {
    if (timer) clearTimeout(timer);
    outer?.removeEventListener('abort', stop);
  }
}

/** Above this many known words we describe the vocabulary by frequency band instead of listing it. */
export const ALLOWED_LIST_MAX = 320;
/** Below this many known words no text can stay inside the list: the learner is treated as a beginner. */
export const BEGINNER_VOCABULARY = 40;

/** How to describe this learner's language to the model. */
export async function buildPitch(
  ctx: Ctx,
  lang: LangCode,
  state: LearnerState,
  context: LearnerContext,
): Promise<Pitch> {
  const known = await ctx.annotator.knownEntries(lang, state);
  const grammar = await ctx.packs.grammar(lang);
  const titles = context.grammarSeen
    .map((id) => grammar.find((g) => g.id === id)?.title)
    .filter((t): t is string => !!t);
  const pitch: Pitch = {
    cefr: context.cefrLabel,
    level: context.level,
    topRank: Math.max(context.knownTopRank, 50),
    extra: context.knownExtra,
    avoid: context.unknownInBand,
    grammar: titles,
  };
  if (known.length <= ALLOWED_LIST_MAX) {
    const captured = [...state.items.values()]
      .filter(
        (i) =>
          i.kind === 'lex' &&
          i.snapshot?.text &&
          ctx.engine.isKnown(state, i.itemId, i.b, ctx.now()),
      )
      .map((i) => i.snapshot?.text as string);
    pitch.allowed = uniq([...known.map((e) => e.lemma), ...captured]);
    pitch.beginner = pitch.allowed.length < BEGINNER_VOCABULARY;
  }
  return pitch;
}

/** Lexicon entries for a list of item ids (non-lexical ids are skipped). */
export async function entriesFor(
  ctx: Ctx,
  lang: LangCode,
  ids: readonly string[],
): Promise<LexEntry[]> {
  const lex = await ctx.packs.lexicon(lang);
  return ids
    .filter((id) => kindOfId(id) === 'lex')
    .map((id) => lex.byId.get(id))
    .filter((e): e is LexEntry => !!e);
}

/**
 * Models spend more tokens on the same sentence in some scripts than in others: about one per
 * word in Spanish, two or more in Arabic, and more again in Hindi and Bengali.
 */
const SCRIPT_TOKENS: Record<ScriptKind, number> = {
  latin: 1,
  han: 1.5,
  arabic: 2,
  devanagari: 2.5,
  bengali: 3,
};

/** An output cap sized for Latin script, made to fit the same amount of text in `lang`. */
export function capFor(lang: LangCode, latinTokens: number): number {
  return Math.ceil(latinTokens * SCRIPT_TOKENS[LANGUAGES[lang].script]);
}

export interface AskOptions<T> {
  id: string;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

/** One structured call. The harness owns the JSON ladder and its own repair; we only name the schema. */
export function ask<T>(model: TutorModel, options: AskOptions<T>): Promise<T> {
  return model.generateObject<T>({
    messages: options.messages,
    schema: options.schema,
    schemaName: options.id.replace(/[^a-zA-Z0-9_]/g, '_'),
    temperature: options.temperature ?? 0.7,
    maxTokens: options.maxTokens,
    signal: options.signal,
    repairs: 1,
  });
}

/** Run a model step; return undefined on any failure except an abort (which always propagates). */
export async function attempt<T>(run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run();
  } catch (error) {
    if (isAbort(error)) throw error;
    return undefined;
  }
}

export function isBadOutput(error: unknown): boolean {
  return error instanceof ModelError && error.code === 'bad-output';
}

/**
 * Annotation options every sentence built for a plan shares: the plan's romanisation setting
 * and the variety label (Arabic msa/egy, Portuguese br/pt). `explicit` is the label on the pack
 * content the sentence came from, when it has one.
 */
export function styleOf(
  plan: ActivityPlan,
  use: 'reading' | 'conversation',
  explicit?: string,
): { romanization: ActivityPlan['constraints']['romanization']; variety?: string } {
  return {
    romanization: plan.constraints.romanization,
    variety: varietyOf(plan.lang, use, explicit),
  };
}

/** Variety of a lexicon entry's examples: Arabic entries are tagged 'msa' or 'egy', Portuguese ones 'pt' when European. */
export function entryVariety(entry: Pick<LexEntry, 'tags'> | undefined): string | undefined {
  return entry?.tags?.find((t) => t === 'msa' || t === 'egy' || t === 'pt' || t === 'br');
}

/** Skill to attach to comprehension questions, alternating when the plan covers both. */
export function inputSkill(plan: ActivityPlan, index: number): 'listening' | 'reading' {
  const listening = plan.skills.includes('listening');
  const reading = plan.skills.includes('reading');
  if (listening && reading) return index % 2 === 0 ? 'reading' : 'listening';
  return listening ? 'listening' : 'reading';
}
