/**
 * After a task (rule 7 and the fluency model's "free production" input):
 *   • up to 3 errors most worth working on — each checked against what the learner really
 *     said, and annotated from the vetted grammar pack where a point matches;
 *   • a CEFR-anchored rubric grade from TWO independent passes: level = their mean on the
 *     ability scale, confidence = their agreement (scaled down for very short samples);
 *   • one specific, honest sentence about something that went well;
 *   • deterministic production measures.
 * Every model step degrades on its own: a failed pass lowers confidence, it never throws.
 */
import type {
  ChatMessage,
  GrammarPoint,
  LangCode,
  LearnerContext,
  LearnerError,
  LearnerState,
  LexEntry,
  ProductionMeasures,
  TaskContent,
  TaskDebrief,
  TutorModel,
} from '@/contracts';
import { ModelError } from '@/contracts';
import { ask, capFor, within } from './ctx';
import type { Ctx } from './ctx';
import { changedRanges, explainError, GRAMMATICAL } from './grammar';
import { measureProduction } from './measure';
import type { ProductionInput } from './measure';
import {
  analysisPrompt,
  ERROR_CATEGORIES,
  gradeAPrompt,
  gradeBPrompt,
  gradeTextPrompt,
} from './prompts/debrief';
import type { DebriefBrief } from './prompts/debrief';
import { varietyOf } from './prompts/shared';
import { judgeTask, quoted, taskKey, toTranscript } from './task-turn';
import { countTokens } from './text';
import { clamp, firstSentences, round } from './util';

export const MAX_DEBRIEF_ERRORS = 3;
/** Two passes this many levels apart (or more) count as complete disagreement. */
export const FULL_DISAGREEMENT = 1.5;
/** Confidence when only one pass produced a usable grade. */
export const SINGLE_PASS_CONFIDENCE = 0.35;
/** Learner tokens needed before a grade can carry full confidence. */
export const FULL_SAMPLE_TOKENS = 25;

type DebriefError = TaskDebrief['errors'][number];
type Category = LearnerError['category'];

/** TaskDebrief plus the objective measures and grading detail (extra fields; see contract note). */
export type DebriefResult = TaskDebrief & {
  measures: ProductionMeasures;
  /** All verified errors found, before choosing the top three. */
  errorCount: number;
  /** Level from each grading pass, null where a pass failed. */
  passes: [number | null, number | null];
};

export interface DebriefInput {
  task: TaskContent;
  history: ChatMessage[];
  state: LearnerState;
  context: LearnerContext;
  /** True if the learner spoke (rather than typed) their turns. */
  spoken?: boolean;
  /** Speaking time and pauses across the learner's turns, when spoken. */
  timing?: ProductionInput['timing'];
}

export async function debrief(ctx: Ctx, input: DebriefInput): Promise<DebriefResult> {
  const { task, state, context } = input;
  const lang = context.lang;
  const scenario = task.scenario;
  const transcript = toTranscript(task, input.history);
  const learnerLines = transcript.filter((t) => t.who === 'learner').map((t) => t.text);
  const lex = await ctx.packs.lexicon(lang);
  const measure = (errorCount: number) =>
    measureProduction(
      { lang, texts: learnerLines, errorCount, timing: input.timing },
      { tools: ctx.tools, lexicon: lex.byId },
    );

  if (!learnerLines.length) {
    return {
      goalMet: false,
      errors: [],
      level: round(context.level, 1),
      confidence: 0,
      wentWell: 'You opened the task. Next time, try a first line — even one word counts.',
      measures: await measure(0),
      errorCount: 0,
      passes: [null, null],
    };
  }

  const brief: DebriefBrief = {
    lang,
    variety: varietyOf(lang, 'conversation', scenario.variety),
    cefr: context.cefrLabel,
    goal: scenario.goal,
    transcript,
    spoken: !!input.spoken,
  };
  const steps = scenario.successCriteria.length;
  // A goal confirmed during the task stays confirmed, and saves a call; otherwise the whole transcript is judged now.
  const progress = ctx.taskProgress.get(taskKey(task));
  const confirmed =
    steps > 0 &&
    !progress?.judgeOwed &&
    progress?.met.length === steps &&
    progress.met.every(Boolean);

  // All model work runs concurrently under ONE deadline. Whatever has not answered by then is
  // cancelled and the debrief is returned without it: measures and partial results beat a hang.
  // Order matters on servers that queue: errors first (they feed the next activity), then the grades.
  const model = ctx.model;
  const limit = ctx.limits.debriefMs;
  const [analysis, gradeA, gradeB, judged] = model
    ? await Promise.all([
        within(limit, (signal) =>
          ask(model, {
            id: analysisPrompt.id,
            messages: analysisPrompt.build(brief),
            schema: analysisPrompt.schema,
            temperature: 0.2,
            maxTokens: capFor(lang, 900),
            signal,
          }),
        ),
        // Two framings, two temperatures, no shared context: the passes are independent.
        within(limit, (signal) =>
          ask(model, {
            id: gradeAPrompt.id,
            messages: gradeAPrompt.build(brief),
            schema: gradeAPrompt.schema,
            temperature: 0,
            maxTokens: 120,
            signal,
          }),
        ),
        within(limit, (signal) =>
          ask(model, {
            id: gradeBPrompt.id,
            messages: gradeBPrompt.build(brief),
            schema: gradeBPrompt.schema,
            temperature: 0.3,
            maxTokens: 120,
            signal,
          }),
        ),
        confirmed
          ? Promise.resolve(undefined)
          : within(limit, (signal) => judgeTask(model, lang, scenario, transcript, signal)),
      ])
    : [undefined, undefined, undefined, undefined];

  /* errors */
  const grammar = await ctx.packs.grammar(lang);
  const candidates: Array<{ error: DebriefError; score: number }> = [];
  for (const [index, raw] of (analysis?.errors ?? []).entries()) {
    const said = raw.said?.trim() ?? '';
    const corrected = raw.corrected?.trim() ?? '';
    if (!said || !corrected) continue;
    if (ctx.tools.normalize(lang, said) === ctx.tools.normalize(lang, corrected)) continue; // not an error
    if (!quoted(lang, learnerLines, said)) continue; // the learner never said this
    const category = normaliseCategory(raw.category, !!input.spoken);
    if (!category) continue;
    const built = await buildError(ctx, lang, grammar, {
      said,
      corrected,
      category,
      note: raw.note ?? '',
      spoken: !!input.spoken,
    });
    candidates.push({ error: built.error, score: errorScore(built, index, task, context) });
  }
  const errors = chooseErrors(candidates);

  /* grade */
  const learnerTokens = learnerLines.reduce((n, line) => n + countTokens(lang, line), 0);
  const grade = combineGrades(
    gradeA ? analyticLevel(gradeA) : null,
    gradeB ? holisticLevel(gradeB) : null,
    learnerTokens,
    context.level,
  );

  /* goal + went well */
  const goalMet =
    confirmed ||
    (steps > 0 &&
      !!judged &&
      Array.from({ length: steps }, (_, i) => judged.done.includes(i + 1)).every(Boolean));
  const measures = await measure(candidates.length);
  const praise =
    analysis &&
    honestPraise(lang, analysis.went_well ?? '', analysis.quote ?? '', learnerLines, !!input.spoken)
      ? secondPerson(calm(firstSentences(analysis.went_well, 1)))
      : '';

  return {
    goalMet,
    errors,
    level: grade.level,
    confidence: grade.confidence,
    wentWell: praise || fallbackPraise(goalMet, scenario.goal, learnerLines, lang),
    measures,
    errorCount: candidates.length,
    passes: grade.passes,
  };
}

/* ───────────────────────────── one piece of free production ───────────────────────────── */

export interface GradeProductionInput {
  lang: LangCode;
  text: string;
  /** What the learner was asked to do, in English. */
  prompt?: string;
  skill: 'speaking' | 'writing';
  state: LearnerState;
  context: LearnerContext;
  timing?: ProductionInput['timing'];
  signal?: AbortSignal;
}

export interface ProductionGrade {
  level: number;
  confidence: number;
  measures: ProductionMeasures;
  /** Level from each grading pass, null where a pass failed or no model is connected. */
  passes: [number | null, number | null];
}

/**
 * Grade one piece of free production (a checkpoint's open answer, a retell): two independent
 * rubric passes — two model calls, run together under one time limit — plus deterministic
 * measures. Without a model, or if neither pass answers, the measures stand alone with
 * confidence 0 and the level is the learner's current one, which the engine then ignores.
 */
export async function gradeProduction(
  ctx: Ctx,
  input: GradeProductionInput,
): Promise<ProductionGrade> {
  const { lang, context, signal } = input;
  const text = input.text.trim();
  const lex = await ctx.packs.lexicon(lang);
  const tokens = countTokens(lang, text);
  const model = ctx.model;
  let gradeA: Awaited<ReturnType<typeof gradeText>> | undefined;
  let gradeB: { level: string; end: string } | undefined;
  if (model && tokens > 0) {
    const brief: DebriefBrief = {
      lang,
      variety: varietyOf(lang, 'conversation'),
      cefr: context.cefrLabel,
      goal: input.prompt?.trim() || 'Say something about yourself.',
      transcript: [{ who: 'learner', text }],
      spoken: input.skill === 'speaking',
      monologue: true,
    };
    [gradeA, gradeB] = await Promise.all([
      within(ctx.limits.gradeMs, (s) => gradeText(model, brief, s), signal),
      within(
        ctx.limits.gradeMs,
        (s) =>
          ask(model, {
            id: gradeBPrompt.id,
            messages: gradeBPrompt.build(brief),
            schema: gradeBPrompt.schema,
            temperature: 0.3,
            maxTokens: 120,
            signal: s,
          }),
        signal,
      ),
    ]);
  }
  if (signal?.aborted) throw new ModelError('aborted', 'Grading was cancelled.');

  const errors =
    gradeA && Number.isFinite(gradeA.errors) ? clamp(Math.round(gradeA.errors), 0, tokens) : 0;
  const measures = await measureProduction(
    { lang, texts: [text], errorCount: errors, timing: input.timing },
    { tools: ctx.tools, lexicon: lex.byId },
  );
  const grade = combineGrades(
    gradeA
      ? analyticLevel({
          range: gradeA.range,
          accuracy: gradeA.accuracy,
          interaction: gradeA.coherence,
        })
      : null,
    gradeB ? holisticLevel(gradeB) : null,
    tokens,
    context.level,
  );
  return { level: grade.level, confidence: grade.confidence, measures, passes: grade.passes };
}

function gradeText(model: TutorModel, brief: DebriefBrief, signal: AbortSignal) {
  return ask(model, {
    id: gradeTextPrompt.id,
    messages: gradeTextPrompt.build(brief),
    schema: gradeTextPrompt.schema,
    temperature: 0,
    maxTokens: 160,
    signal,
  });
}

/**
 * Two pass levels → one grade. Each pass is first capped at what a sample of this size can
 * show; the level is their mean and the confidence their agreement, scaled down for short
 * samples. One pass alone carries reduced confidence; none carries zero and the prior level.
 */
export function combineGrades(
  rawA: number | null,
  rawB: number | null,
  learnerTokens: number,
  prior: number,
): { level: number; confidence: number; passes: [number | null, number | null] } {
  const sample = clamp(learnerTokens / FULL_SAMPLE_TOKENS, 0.2, 1);
  const ceiling = evidenceCeiling(learnerTokens);
  const a = rawA === null ? null : Math.min(rawA, ceiling);
  const b = rawB === null ? null : Math.min(rawB, ceiling);
  let level = prior;
  let confidence = 0;
  if (a !== null && b !== null) {
    level = (a + b) / 2;
    confidence = (1 - Math.min(1, Math.abs(a - b) / FULL_DISAGREEMENT)) * sample;
  } else if (a !== null || b !== null) {
    level = (a ?? b) as number;
    confidence = SINGLE_PASS_CONFIDENCE * sample;
  }
  return {
    level: round(clamp(level, 0, 6), 1),
    confidence: round(clamp(confidence, 0, 1), 2),
    passes: [a === null ? null : round(a, 2), b === null ? null : round(b, 2)],
  };
}

/* ───────────────────────────── errors ───────────────────────────── */

function normaliseCategory(raw: string | undefined, spoken: boolean): Category | null {
  const s = (raw ?? '').toLowerCase().replace(/[_\s]+/g, '-');
  if ((ERROR_CATEGORIES as readonly string[]).includes(s)) return s as Category;
  if (/vocab|lexic|word-choice|wrong-word/.test(s)) return 'vocabulary';
  if (/order|syntax/.test(s)) return 'word-order';
  if (/agree|gender|number|concord/.test(s)) return 'agreement';
  if (/spell|orthograph|accent|diacritic|typo/.test(s)) return 'spelling';
  if (/pronunc/.test(s)) return spoken ? 'pronunciation' : null;
  if (/regist|formal|polite/.test(s)) return 'register';
  if (/gramm|verb|tense|conjug|article|preposition|case|mood|aspect|particle/.test(s))
    return 'grammar';
  return 'other';
}

/** For structural errors with no vetted grammar point: no rule is claimed, because none can be quoted. */
const NEUTRAL_NOTE = 'Compare your version with the corrected one and notice what changed.';

interface BuiltError {
  error: DebriefError;
  point?: GrammarPoint;
}

async function buildError(
  ctx: Ctx,
  lang: LangCode,
  grammar: readonly GrammarPoint[],
  raw: { said: string; corrected: string; category: Category; note: string; spoken: boolean },
): Promise<BuiltError> {
  const error: DebriefError = {
    said: raw.said,
    corrected: raw.corrected,
    category: raw.category,
    note: calm(firstSentences(raw.note, 2)),
    skill: raw.spoken ? 'speaking' : 'writing',
  };
  if (GRAMMATICAL.has(raw.category)) {
    // A point is attached only if this is a slip the point is about, where its cues are (see explainError).
    const ranges = await changedRanges(lang, ctx.tools, raw.said, raw.corrected);
    const explained = explainError(lang, grammar, raw, ranges);
    if (explained) {
      // Grammar notes are quoted from the vetted pack, not written by the model (rule 11):
      // the note of the listed error this slip is, else the point's own summary.
      const { point } = explained;
      error.note = firstSentences(explained.note ?? point.summary, 2);
      error.itemId = point.id;
      return { error, point };
    }
    error.note = NEUTRAL_NOTE;
    return { error };
  }

  if (raw.category === 'vocabulary') {
    // Map to the word the learner needed, so it can be scheduled.
    const lex = await ctx.packs.lexicon(lang);
    const saidKeys = new Set(
      (await ctx.tools.tokenize(lang, raw.said))
        .filter((t) => t.isWord)
        .map((t) => ctx.tools.normalize(lang, t.surface)),
    );
    const content = new Set(['noun', 'verb', 'adj', 'adv']);
    // Of the words the learner did not say, the content word — and the rarest one — is the one they were missing.
    const entry = (await ctx.tools.tokenize(lang, raw.corrected))
      .filter((t) => t.isWord && !saidKeys.has(ctx.tools.normalize(lang, t.surface)))
      .map((t) => lex.byId.get(t.itemIds[0] ?? ''))
      .filter((e): e is LexEntry => !!e)
      .sort(
        (x, y) => Number(content.has(y.pos)) - Number(content.has(x.pos)) || y.rank - x.rank,
      )[0];
    if (entry) {
      error.itemId = entry.id;
      if (!error.note) error.note = `“${entry.lemma}” means “${entry.glosses[0]}”.`;
    }
  }
  if (!error.note) error.note = NEUTRAL_NOTE;
  return { error };
}

const CATEGORY_WEIGHT: Record<Category, number> = {
  vocabulary: 3,
  grammar: 3,
  'word-order': 2.5,
  agreement: 2,
  register: 1.5,
  pronunciation: 1.5,
  spelling: 1,
  other: 1,
};

/** How much an error is worth working on: impact on meaning, treatability, relevance to the task, recurrence. */
function errorScore(
  built: BuiltError,
  index: number,
  task: TaskContent,
  context: LearnerContext,
): number {
  let score = CATEGORY_WEIGHT[built.error.category];
  score += Math.max(0, 5 - index) * 0.3; // the model listed the most disruptive first
  if (built.point) {
    score += 0.5; // a vetted explanation exists
    if (task.scenario.targetGrammar.includes(built.point.id)) score += 1.5;
    if (context.grammarSeen.includes(built.point.id)) score += 1; // already met: ripe for self-repair
  }
  const recurring = context.recentErrors.some(
    (e) =>
      (built.error.itemId && e.itemId === built.error.itemId) ||
      e.corrected === built.error.corrected,
  );
  if (recurring) score += 1;
  return score;
}

/** Best three, preferring different underlying items so one rule does not fill the whole list. */
function chooseErrors(candidates: Array<{ error: DebriefError; score: number }>): DebriefError[] {
  const sorted = candidates.slice().sort((a, b) => b.score - a.score);
  const chosen: DebriefError[] = [];
  const seen = new Set<string>();
  for (const { error } of sorted) {
    if (chosen.length >= MAX_DEBRIEF_ERRORS) break;
    const key = error.itemId ?? `${error.said}→${error.corrected}`;
    if (seen.has(key)) continue;
    seen.add(key);
    chosen.push(error);
  }
  for (const { error } of sorted) {
    if (chosen.length >= MAX_DEBRIEF_ERRORS) break;
    if (!chosen.includes(error)) chosen.push(error);
  }
  return chosen;
}

/* ───────────────────────────── grading ───────────────────────────── */

/** CEFR label → band index: below A1 = 0, A1 = 1 … C2 = 6. Lenient about how models write labels. */
export function parseCefr(label: string | undefined): number | null {
  const s = (label ?? '').toLowerCase().trim();
  if (!s) return null;
  if (/below|pre|under|beginner|^a0|^0$|</.test(s)) return 0;
  const m = /([abc])\s*-?\s*([12])/.exec(s);
  if (m) return ({ a: 0, b: 2, c: 4 }[m[1] as 'a' | 'b' | 'c'] as number) + Number(m[2]);
  const n = Number(s);
  return Number.isFinite(n) && s.length <= 3 ? clamp(Math.round(n), 0, 6) : null;
}

/** A band's place on the ability scale (A1 achieved = 1.0, so "A1 production" spans 1.0–2.0). */
function bandLevel(band: number, position: number): number {
  return Math.min(6, band + position);
}

export function analyticLevel(out: {
  range: string;
  accuracy: string;
  interaction: string;
}): number | null {
  const bands = [parseCefr(out.range), parseCefr(out.accuracy), parseCefr(out.interaction)].filter(
    (b): b is number => b !== null,
  );
  if (bands.length < 2) return null;
  return bandLevel(bands.reduce((a, b) => a + b, 0) / bands.length, 0.5);
}

export function holisticLevel(out: { level: string; end: string }): number | null {
  const band = parseCefr(out.level);
  if (band === null) return null;
  const end = (out.end ?? '').toLowerCase();
  return bandLevel(
    band,
    /low|bottom|weak/.test(end) ? 0.2 : /high|top|strong|upper/.test(end) ? 0.8 : 0.5,
  );
}

/**
 * Highest level a sample of this many learner tokens can be evidence for. Connected discourse
 * (B1 and up) cannot be shown in a handful of words, whatever a grader says.
 */
export function evidenceCeiling(learnerTokens: number): number {
  if (learnerTokens < 10) return 2; // at most the top of A1
  if (learnerTokens < 30) return 3; // at most the top of A2
  if (learnerTokens < 80) return 4; // at most the top of B1
  return 6;
}

/* ───────────────────────────── went well ───────────────────────────── */

/**
 * Is the model's "went well" sentence specific and true to the transcript? Its supporting quote
 * and anything it puts in quotation marks must be the learner's own words; it may not praise
 * what cannot be observed (pronunciation in typed text) or fall back on superlatives.
 */
export function honestPraise(
  lang: LangCode,
  text: string,
  quote: string,
  learnerLines: readonly string[],
  spoken: boolean,
): boolean {
  if (text.trim().length < 12 || !quote.trim() || !quoted(lang, learnerLines, quote)) return false;
  const cited = [
    ...text.matchAll(/[“"‘«]([^”"’»]{2,80})[”"’»]|(?<![\p{L}])'([^']{2,80})'(?![\p{L}])/gu),
  ].map((m) => m[1] ?? m[2] ?? '');
  if (cited.some((span) => !quoted(lang, learnerLines, span))) return false;
  if (!spoken && /pronunc|accent|intonation|sounded|fluen/i.test(text)) return false;
  return !/\b(?:perfect|flawless|excellent|amazing|fantastic|awesome|great job|well done|wonderful|impressive)/i.test(
    text,
  );
}

/** The sentence is shown to the learner, so it speaks to them. */
function secondPerson(text: string): string {
  return text
    .replace(/^The (?:learner|student|user)\b/i, 'You')
    .replace(/\bthe (?:learner|student|user)'s\b/gi, 'your')
    .replace(/\bthe (?:learner|student|user)\b/gi, 'you');
}

/** Competence feedback, not cheerleading: no exclamation marks, and no trailing commentary after a dash. */
function calm(text: string): string {
  const plain = text.replace(/!+/g, '.').replace(/\s+/g, ' ').trim();
  const clause = plain.split(/\s[–—-]\s/)[0]?.trim() ?? plain;
  return clause.length >= 20 && clause.length < plain.length
    ? `${clause.replace(/[.,;:]$/, '')}.`
    : plain;
}

function fallbackPraise(
  goalMet: boolean,
  goal: string,
  lines: readonly string[],
  lang: LangCode,
): string {
  const longest = lines.reduce(
    (best, line) => (countTokens(lang, line) > countTokens(lang, best) ? line : best),
    lines[0] ?? '',
  );
  const n = countTokens(lang, longest);
  const unit = lang === 'zh' ? 'characters' : 'words';
  if (goalMet) return `You got it done: ${goal.replace(/\.$/, '')}.`;
  if (lines.length >= 3)
    return `You kept the conversation going for ${lines.length} turns; your longest line was ${n} ${unit}.`;
  return `You said “${longest}” — ${n} ${unit} of your own.`;
}
