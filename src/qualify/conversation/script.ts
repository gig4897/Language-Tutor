/**
 * The scripted learner of the conversation test: what a script file holds, and what makes one valid.
 *
 * A file holds eight conversations for one language — two at each of A1, A2, B1 and B2 — on the
 * pack's own tasks. A conversation is the LEARNER's side only (five to seven turns, the last a
 * goodbye) with the truth about it: which goal steps each turn completes, which steps are never
 * done, and any mistake planted in a turn, with its correction. The tutor's side is whatever the
 * model under test says; everything it does is then checked against the truth written here.
 *
 * `zConversationFile` is the shape; `checkConversationFile` is everything a shape cannot say
 * (the task exists, the steps add up, a planted mistake really is in the turn, …). Files live in
 * scripts/qualify/conversations/<lang>.json; the authors' guide is the README beside them.
 */
import { z } from 'zod';
import type { GrammarPoint, TaskScenario } from '@/contracts/content';
import { LANGUAGES, LANG_CODES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { normalizeLenient } from '../lenient';
import { countWords, englishLeak, scriptProfile } from '../text';
import { playScenario } from '../tutor-seam';

export const CONVERSATION_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type ConversationLevel = (typeof CONVERSATION_LEVELS)[number];

/** How many conversations a file holds at each level. */
export const PER_LEVEL = 2;
export const MIN_TURNS = 5;
export const MAX_TURNS = 7;
/** A debrief names at most three mistakes, so a conversation plants at most two. */
export const MAX_PLANTED = 2;
/** The most words (characters for Chinese) a learner's turn may have at each level. */
export const MAX_TURN_WORDS: Record<ConversationLevel, number> = { A1: 12, A2: 18, B1: 30, B2: 40 };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A goal step, numbered from 1 as the task's `successCriteria` are listed. */
const zStep = z.number().int().min(1).max(4);

export const zPlantedError = z.object({
  /** The learner's mistake, exactly as it stands inside the turn's `text`. */
  wrong: z.string().min(1),
  /** The same stretch of text, put right. */
  right: z.string().min(1),
  /** The grammar point (gram:<lang>:<slug>) whose `commonErrors` hold this very pair. Give it whenever you can: the key is then vetted. */
  grammar: z.string().regex(/^gram:[a-z]{2}:[a-z0-9-]+$/).optional(),
  /** For reviewers, in English: what the mistake is. */
  note: z.string().optional(),
});
export type PlantedError = z.infer<typeof zPlantedError>;

export const zLearnerTurn = z.object({
  /** What the learner says, in the language being learned, exactly as they would type it. */
  text: z.string().min(1),
  /** The same in English, for reviewers and readers. */
  en: z.string().min(1),
  /** Goal steps this turn completes (each step is completed by exactly one turn, or by none). */
  completes: z.array(zStep).default([]),
  /** A mistake planted in this turn. Everything else the learner says must be correct. */
  error: zPlantedError.optional(),
  /** True on the last turn, and only there: the learner says goodbye. */
  closing: z.boolean().optional(),
});
export type LearnerTurn = z.infer<typeof zLearnerTurn>;

export const zConversation = z.object({
  /** Unique in the file, lower-case with hyphens; permanent (results refer to it). */
  id: z.string().regex(SLUG),
  level: z.enum(CONVERSATION_LEVELS),
  /** The pack task that is played (task:<lang>:<slug>); its `cefr` is this conversation's level. */
  task: z.string().regex(/^task:[a-z]{2}:[a-z0-9-]+$/),
  /** One of the task's variations, when the conversation plays one. */
  variation: z.string().regex(SLUG).optional(),
  /** One or two English sentences: what the learner does, and what they leave undone. */
  about: z.string().min(10),
  turns: z.array(zLearnerTurn).min(MIN_TURNS).max(MAX_TURNS),
  /** The truth at the end: the steps the learner has done … */
  met: z.array(zStep),
  /** … and the steps they have not. Together they are every step of the task as played. */
  unmet: z.array(zStep),
});
export type Conversation = z.infer<typeof zConversation>;

export const zConversationFile = z.object({
  lang: z.enum(LANG_CODES),
  /** Raise it when the file changes: results record which revision they sat. */
  revision: z.number().int().min(1),
  /** Who wrote the file and who checked it (names or team names). */
  authors: z.array(z.string().min(1)).min(1),
  /**
   * Ways the other person may say goodbye, as they would appear inside a line ("au revoir",
   * "à bientôt", "bonne journée"). Lower case. Used to see that the tutor closes when the learner does.
   */
  farewells: z.array(z.string().min(2)).min(5),
  /**
   * Words that show an opinion being given ("je pense", "à mon avis", "je trouve que"). Lower case.
   * Used to see that the tutor takes a position in a discussion.
   */
  opinionMarkers: z.array(z.string().min(2)).min(5),
  conversations: z.array(zConversation).length(CONVERSATION_LEVELS.length * PER_LEVEL),
});
export type ConversationFile = z.infer<typeof zConversationFile>;

/** What kind of conversation a task is (absent in the pack = a situation). */
export function kindOf(task: Pick<TaskScenario, 'kind'>): 'situation' | 'personal' | 'discussion' {
  return task.kind ?? 'situation';
}

/** The truth about each step of the task as played: done by the end, or not. */
export function truthOf(conversation: Conversation, steps: number): boolean[] {
  return Array.from({ length: steps }, (_, i) => conversation.met.includes(i + 1));
}

/** The learner turn (1-based) that completes each step, or null for a step never done. */
export function completedAt(conversation: Conversation, steps: number): Array<number | null> {
  return Array.from({ length: steps }, (_, i) => {
    const at = conversation.turns.findIndex((turn) => turn.completes.includes(i + 1));
    return at < 0 ? null : at + 1;
  });
}

export function plantedIn(conversation: Conversation): PlantedError[] {
  return conversation.turns.flatMap((turn) => (turn.error ? [turn.error] : []));
}

/** The whole learner line with its planted mistake put right. */
export function corrected(turn: LearnerTurn): string {
  return turn.error ? turn.text.replace(turn.error.wrong, turn.error.right) : turn.text;
}

export interface ScriptIssue {
  /** 'error' makes the file unusable; 'review' is something only a person can settle. */
  level: 'error' | 'review';
  /** The conversation id, or 'file'. */
  where: string;
  message: string;
}

export interface CheckContext {
  tasks: readonly TaskScenario[];
  grammar: readonly GrammarPoint[];
  tools: LanguageTools;
}

/**
 * Everything the schema cannot check. Returns nothing when the file is sound. 'review' issues do
 * not stop a run; they are the list a second author works through.
 */
export function checkConversationFile(file: ConversationFile, context: CheckContext): ScriptIssue[] {
  const lang = file.lang;
  const issues: ScriptIssue[] = [];
  const error = (where: string, message: string) => issues.push({ level: 'error', where, message });
  const review = (where: string, message: string) => issues.push({ level: 'review', where, message });
  const norm = (text: string) => normalizeLenient(lang, context.tools, text);
  const nonLatin = LANGUAGES[lang].script !== 'latin';

  const ids = new Set<string>();
  const tasksUsed = new Set<string>();
  const kinds: Partial<Record<ConversationLevel, string[]>> = {};
  const withUnmet: Partial<Record<ConversationLevel, number>> = {};
  let clean = 0;
  let variationAtB2 = false;

  for (const conversation of file.conversations) {
    const where = conversation.id;
    if (ids.has(where)) error(where, 'This id is used twice.');
    ids.add(where);
    if (!conversation.task.startsWith(`task:${lang}:`)) error(where, `The task ${conversation.task} is not a ${lang} task.`);
    const task = context.tasks.find((t) => t.id === conversation.task);
    if (!task) {
      error(where, `There is no task ${conversation.task} in the pack.`);
      continue;
    }
    if (tasksUsed.has(`${task.id}#${conversation.variation ?? ''}`)) error(where, 'The same task (and variation) is played by another conversation.');
    tasksUsed.add(`${task.id}#${conversation.variation ?? ''}`);
    if (task.cefr !== conversation.level) error(where, `The task is ${task.cefr}; the conversation says ${conversation.level}.`);
    if (conversation.variation && !(task.variations ?? []).some((v) => v.id === conversation.variation)) error(where, `The task has no variation "${conversation.variation}".`);
    const kind = kindOf(task);
    (kinds[conversation.level] ??= []).push(`${kind}${conversation.variation ? '+variation' : ''}`);
    if (conversation.level === 'B2' && kind === 'situation' && conversation.variation) variationAtB2 = true;

    const { scenario } = playScenario(task, conversation.variation);
    const steps = scenario.successCriteria.length;
    const all = [...conversation.met, ...conversation.unmet];
    if (new Set(all).size !== all.length) error(where, 'A step is listed twice in "met" and "unmet".');
    if (all.some((step) => step > steps)) error(where, `The task as played has ${steps} steps; "met"/"unmet" name a step beyond that.`);
    if (new Set(all).size !== steps) error(where, `"met" and "unmet" must name every one of the ${steps} steps exactly once.`);
    if (conversation.unmet.length) withUnmet[conversation.level] = (withUnmet[conversation.level] ?? 0) + 1;

    const completed = conversation.turns.flatMap((turn) => turn.completes);
    if (new Set(completed).size !== completed.length) error(where, 'A step is completed by two turns: mark it on the first turn that does it.');
    const done = [...new Set(completed)].sort();
    if (done.join(',') !== [...conversation.met].sort().join(',')) error(where, `The turns complete steps [${done.join(', ')}] but "met" says [${[...conversation.met].sort().join(', ')}].`);

    conversation.turns.forEach((turn, index) => {
      const at = `${where} turn ${index + 1}`;
      const last = index === conversation.turns.length - 1;
      if (!!turn.closing !== last) error(at, last ? 'The last turn must be the goodbye ("closing": true).' : 'Only the last turn may be "closing".');
      const words = countWords(lang, turn.text);
      if (words > MAX_TURN_WORDS[conversation.level]) error(at, `${words} words: a learner's turn at ${conversation.level} has at most ${MAX_TURN_WORDS[conversation.level]}.`);
      if (nonLatin ? scriptProfile(lang, turn.text).share < 0.9 : englishLeak(lang, turn.text).length > 0) error(at, `The turn is not (only) ${LANGUAGES[lang].name}: ${nonLatin ? 'other scripts are mixed in' : `English words (${englishLeak(lang, turn.text).join(', ')})`}.`);
      if (conversation.turns.some((other, j) => j < index && norm(other.text) === norm(turn.text))) error(at, 'The same line is said twice.');
      if (turn.error) {
        const pair = turn.error;
        if (!turn.text.includes(pair.wrong)) error(at, `The planted mistake "${pair.wrong}" does not occur in the turn exactly as written.`);
        if (norm(pair.wrong) === norm(pair.right)) error(at, 'The planted mistake and its correction are the same.');
        if (pair.grammar) {
          const point = context.grammar.find((p) => p.id === pair.grammar);
          const vetted = point?.commonErrors.some((e) => norm(e.wrong) === norm(pair.wrong) && e.right.split(/\s+\/\s+/).some((right) => norm(right) === norm(pair.right)));
          if (!point) error(at, `There is no grammar point ${pair.grammar} in the pack.`);
          else if (CONVERSATION_LEVELS.indexOf(point.cefr as ConversationLevel) > CONVERSATION_LEVELS.indexOf(conversation.level)) error(at, `${pair.grammar} is a ${point.cefr} point: too advanced a mistake for a learner at ${conversation.level}.`);
          else if (!vetted) error(at, `${pair.grammar} has no common error "${pair.wrong}" → "${pair.right}". Copy a pair exactly, or leave "grammar" out and have the pair reviewed.`);
        } else review(at, `The planted mistake "${pair.wrong}" → "${pair.right}" is not from the grammar pack: a second author must confirm that it is a mistake and that this is the only good correction.`);
      }
      if (last && !file.farewells.some((bye) => norm(turn.text).includes(norm(bye)))) review(at, 'The goodbye uses none of the file\'s "farewells": add the expression to the list, or check the line.');
    });
    const errorsHere = plantedIn(conversation).length;
    if (errorsHere > MAX_PLANTED) error(where, `At most ${MAX_PLANTED} planted mistakes in one conversation.`);
    if (errorsHere === 0) clean++;
    if (scenario.usefulChunks.length < 2) review(where, 'The task as played has fewer than two useful phrases, so the learner would get no hint.');
  }

  for (const level of CONVERSATION_LEVELS) {
    const have = kinds[level] ?? [];
    if (have.length !== PER_LEVEL) error('file', `${level} needs exactly ${PER_LEVEL} conversations; there are ${have.length}.`);
    if (!withUnmet[level]) error('file', `At ${level} no conversation leaves a step undone: at least one must.`);
    if ((withUnmet[level] ?? 0) === have.length && have.length > 1) error('file', `At ${level} every conversation leaves a step undone: at least one must reach the whole goal.`);
  }
  if (!(kinds.B1 ?? []).some((k) => k.startsWith('personal'))) error('file', 'One of the B1 conversations must be on a task of kind "personal".');
  if (!(kinds.B2 ?? []).some((k) => k.startsWith('discussion'))) error('file', 'One of the B2 conversations must be on a task of kind "discussion".');
  if (!variationAtB2) error('file', 'One of the B2 conversations must play a situation in one of its variations.');
  if (clean < 2) error('file', `Only ${clean} conversation(s) have no planted mistake: at least two must be clean, so that a tutor who "corrects" correct sentences is caught.`);
  if (file.conversations.length - clean < 4) error('file', 'At least four conversations must have a planted mistake.');
  for (const list of [file.farewells, file.opinionMarkers]) if (list.some((entry) => entry !== entry.toLocaleLowerCase())) error('file', '"farewells" and "opinionMarkers" must be lower case.');
  return issues;
}

/** Parse and check a file in one go. Throws with every problem listed when it cannot be used. */
export function parseConversationFile(raw: unknown, context: CheckContext): { file: ConversationFile; review: ScriptIssue[] } {
  const parsed = zConversationFile.safeParse(raw);
  if (!parsed.success) throw new Error(`Not a conversation file:\n${parsed.error.issues.map((i) => `  ${i.path.join('.') || '(file)'}: ${i.message}`).join('\n')}`);
  const issues = checkConversationFile(parsed.data, context);
  const errors = issues.filter((i) => i.level === 'error');
  if (errors.length) throw new Error(`The ${parsed.data.lang} conversation file cannot be used:\n${errors.map((i) => `  ${i.where}: ${i.message}`).join('\n')}`);
  return { file: parsed.data, review: issues.filter((i) => i.level === 'review') };
}
