/**
 * One learner turn in a live task (rules 6 and 7).
 *
 * The model streams its in-character line followed by a small plain-text state block (see
 * prompts/task.ts). This file:
 *   • streams only the line to the UI — never the state block, role labels or "thinking";
 *   • holds the tutor to its talk budget (from A2: at most 2× the learner's tokens in the task);
 *   • parses the state block leniently, and if it is missing makes one small judge call;
 *   • never corrects in flow, except to pass on a single recast when meaning was blocked.
 */
import { LANGUAGES, ModelError } from '@/contracts';
import type {
  ChatMessage,
  LangCode,
  LearnerContext,
  LearnerState,
  TaskContent,
  TaskScenario,
  TaskTurnResult,
  TutorModel,
} from '@/contracts';
import { ask, attempt } from './ctx';
import type { Ctx } from './ctx';
import { isAbort, NEEDS_MODEL_HINT, TutorError } from './errors';
import { varietyOf } from './prompts/shared';
import { judgePrompt, LEARNER, STATE_MARK, turnPrompt, YOU } from './prompts/task';
import type { TurnBrief } from './prompts/task';
import { CHARACTER_NAMES } from './strings';
import { countTokens, normKey } from './text';
import { clamp, cleanLine, splitSentences } from './util';

/** From A2 the tutor may use at most this many times the learner's tokens within a task. */
export const TALK_RATIO = 2;
/** Even after a one-word answer the character must be able to say something. */
export const MIN_REPLY_TOKENS = 4;
export const MAX_REPLY_TOKENS = 30;
/** Below A2 there is no ratio rule, but replies stay short. */
export const BEGINNER_REPLY_TOKENS = 14;

export type Transcript = TurnBrief['transcript'];

/* ───────────────────────────── transcript + budget ───────────────────────────── */

export function messageText(message: ChatMessage): string {
  if (typeof message.content === 'string') return message.content;
  return message.content.map((p) => (p.type === 'text' ? p.text : '')).join(' ');
}

/** History (assistant = tutor, user = learner) as a transcript that always starts with the opening line. */
export function toTranscript(
  task: TaskContent,
  history: readonly ChatMessage[],
  learnerSaid?: string,
): Transcript {
  const out: Transcript = [];
  for (const message of history) {
    if (message.role === 'system') continue;
    const text = messageText(message).trim();
    if (text) out.push({ who: message.role === 'assistant' ? 'tutor' : 'learner', text });
  }
  const opening = task.opening.text.trim();
  if (opening && !out.some((t) => t.who === 'tutor' && t.text === opening))
    out.unshift({ who: 'tutor', text: opening });
  if (learnerSaid?.trim()) out.push({ who: 'learner', text: learnerSaid.trim() });
  return out;
}

export interface TalkBudget {
  tokens: number;
  /** True when the 2× rule applies (A2 and above): the budget is then a hard limit. */
  strict: boolean;
}

export function talkBudget(lang: LangCode, level: number, transcript: Transcript): TalkBudget {
  if (level < 2) return { tokens: BEGINNER_REPLY_TOKENS, strict: false };
  let learner = 0;
  let tutor = 0;
  for (const t of transcript) {
    if (t.who === 'learner') learner += countTokens(lang, t.text);
    else tutor += countTokens(lang, t.text);
  }
  return {
    tokens: clamp(TALK_RATIO * learner - tutor, MIN_REPLY_TOKENS, MAX_REPLY_TOKENS),
    strict: true,
  };
}

/* ───────────────────────────── protocol parsing ───────────────────────────── */

export interface TurnState {
  reply: string;
  en?: string;
  /** 1-based numbers of the goal steps reported done; undefined when the model gave no usable `done`. */
  done?: number[];
  understood?: boolean;
  meant?: string;
}

const LABELS = ['en', 'done', 'understood', 'meant'] as const;
/** A state label at the start of a line AFTER some reply text ("en:" on the first line is not a block). */
const STATE_LINE = /\n[ \t>*_#-]*(?:en|done|understood|meant)[ \t*_]*[:=]/i;
const NEXT_SPEAKER = new RegExp(`\\n\\s*(?:\\*\\*)?${LEARNER}(?:\\*\\*)?\\s*[:：]`, 'i');
const LEAD_LABEL = new RegExp(
  `^(?:\\*\\*)?(?:${YOU}|TUTOR|ASSISTANT|REPLY|CHARACTER)(?:\\*\\*)?\\s*[:：]\\s*`,
  'i',
);

/** Remove a reasoning block some local models put in front of their answer. */
function stripThinking(raw: string, final: boolean): string | null {
  const lead = raw.trimStart();
  if (lead.startsWith('<think>')) {
    const end = lead.indexOf('</think>');
    if (end < 0) return final ? '' : null;
    return lead.slice(end + '</think>'.length);
  }
  if (!final && lead.length < 7 && '<think>'.startsWith(lead)) return null;
  return raw;
}

/** Where the visible line ends: at the state mark (or any line starting with "#"), a state label on its own line, or the learner's label. */
function cutIndex(text: string): number {
  const found = [
    text.indexOf(STATE_MARK),
    text.search(/\n[ \t]*#/),
    text.search(NEXT_SPEAKER),
    text.search(STATE_LINE),
  ].filter((i) => i >= 0);
  return found.length ? Math.min(...found) : -1;
}

/** The part of the raw stream that is safe to show so far. Monotonic: it only ever grows. */
export function visibleReply(raw: string, final: boolean): string {
  const unthought = stripThinking(raw, final);
  if (unthought === null) return '';
  let text = unthought.trimStart();
  // Wait for enough text to tell a role label ("YOU:") from the line itself.
  if (!final && text.length < 12 && !text.includes('\n')) return '';
  text = text.replace(LEAD_LABEL, '').replace(/^["“«]+/u, '');

  const cut = cutIndex(text);
  if (cut >= 0) return tidy(text.slice(0, cut), true);
  if (final) return tidy(text, true);

  // Hold back anything that could still turn out to be the start of the state block…
  let safe = text.replace(/#{1,2}$/, '');
  const lastBreak = safe.lastIndexOf('\n');
  if (lastBreak >= 0) {
    const tail = safe
      .slice(lastBreak + 1)
      .trimStart()
      .toLowerCase();
    const markers = [STATE_MARK, `${LEARNER.toLowerCase()}:`, ...LABELS.map((l) => `${l}:`)];
    if (
      tail.length < 14 &&
      markers.some((m) => m.startsWith(tail) || tail.startsWith(m.replace(':', '')))
    )
      safe = safe.slice(0, lastBreak);
  }
  // …and an unfinished *stage direction* or markdown marker.
  if ((safe.match(/\*/g)?.length ?? 0) % 2 === 1) safe = safe.slice(0, safe.lastIndexOf('*'));
  return tidy(safe, false);
}

function tidy(text: string, closed: boolean): string {
  const out = text
    .replace(/\*\*|`+/g, '') // markdown bold, code fences
    .replace(/\*[^*\n]{1,60}\*/g, ' ') // *stage directions*
    .replace(/[ \t]*[\r\n]+[ \t]*/g, ' ')
    .replace(/[ \t]{2,}/g, ' ') // ordinary spaces only: a no-break space before ? ! : ; is French typography
    .trim();
  // A closing quote is only stripped once the line is complete (mid-stream it may be followed by more).
  return closed ? out.replace(/["”»]+$/u, '').trim() : out;
}

function field(block: string, label: string): string | undefined {
  const m = new RegExp(`(?:^|\\n)[ \\t>*_#-]*${label}[ \\t*_]*[:=][ \\t*_]*([^\\n]*)`, 'i').exec(
    block,
  );
  const value = m?.[1]?.trim();
  return value ? cleanLine(value) : undefined;
}

const EMPTY_VALUE = /^(?:-+|—|n\/?a|none|null|nothing|<.*>|\(.*\))?$/i;

export function parseTurn(raw: string): TurnState {
  const unthought = stripThinking(raw, true) ?? '';
  const reply = visibleReply(raw, true);
  const text = unthought.trimStart();
  const cut = cutIndex(text);
  const block = cut >= 0 ? text.slice(cut) : '';
  const state: TurnState = { reply };
  if (!block) return state;

  // Some models answer the block as JSON; accept that too.
  const json = /\{[\s\S]*\}/.exec(block)?.[0];
  if (json) {
    try {
      const o = JSON.parse(json) as Record<string, unknown>;
      if (typeof o.en === 'string') state.en = o.en.trim();
      if (Array.isArray(o.done))
        state.done = o.done.map(Number).filter((n) => Number.isInteger(n) && n > 0);
      if (typeof o.understood === 'boolean') state.understood = o.understood;
      if (typeof o.meant === 'string' && !EMPTY_VALUE.test(o.meant.trim()))
        state.meant = o.meant.trim();
      if (state.done) return state;
    } catch {
      /* not JSON after all — read it as labelled lines */
    }
  }

  const en = field(block, 'en');
  if (en && !EMPTY_VALUE.test(en)) state.en = en;
  const done = field(block, 'done');
  if (done !== undefined) {
    const numbers = (done.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0);
    if (numbers.length) state.done = [...new Set(numbers)];
    else if (/^(?:none|no|nothing|0|-+|—|\[\s*\])\.?$/i.test(done)) state.done = [];
  } else if (/(?:^|\n)[ \t>*_#-]*done[ \t*_]*[:=][ \t]*(?:\n|$)/i.test(block)) {
    state.done = []; // "done:" left empty means none
  }
  const understood = field(block, 'understood');
  if (understood) {
    if (/^(?:yes|y|true|sí|si|oui|sim)\b/i.test(understood)) state.understood = true;
    else if (/^(?:no|n|false|non|não)\b/i.test(understood)) state.understood = false;
  }
  const meant = field(block, 'meant');
  if (meant && !EMPTY_VALUE.test(meant)) state.meant = meant;
  return state;
}

/* ───────────────────────────── streaming ───────────────────────────── */

/**
 * Releases the visible line to the UI. With a strict budget it releases whole sentences only,
 * and stops before the sentence that would break the budget — so nothing is ever shown and
 * then taken back.
 */
export class ReplyStream {
  private raw = '';
  private shown = '';

  constructor(
    private readonly lang: LangCode,
    private readonly budget: TalkBudget,
    private readonly onDelta?: (text: string) => void,
  ) {}

  get text(): string {
    return this.raw;
  }
  /** What has been released so far. */
  get released(): string {
    return this.shown;
  }

  push(chunk: string): void {
    this.raw += chunk;
    this.release(false);
  }

  /** Flush at end of stream; returns the final released line. */
  finish(): string {
    this.release(true);
    return this.shown.trim();
  }

  private release(final: boolean): void {
    const visible = visibleReply(this.raw, final);
    const allowed = this.withinBudget(visible, final);
    if (allowed.length > this.shown.length && allowed.startsWith(this.shown)) {
      const delta = allowed.slice(this.shown.length);
      this.shown = allowed;
      this.onDelta?.(delta);
    }
  }

  private withinBudget(visible: string, final: boolean): string {
    const pieces = splitSentences(visible);
    if (!pieces.length) return '';
    // The last piece is still being written unless the stream is over or it ends a sentence.
    const complete =
      final || /[.!?…。！？।॥؟]["'»”’)\]]*\s*$/u.test(visible) ? pieces : pieces.slice(0, -1);
    if (!this.budget.strict) {
      // Beginners: stream freely, but stop at the end of the sentence that passes the cap.
      let out = '';
      let used = 0;
      for (let i = 0; i < pieces.length; i++) {
        if (used >= this.budget.tokens && i > 0) return out;
        out += pieces[i] as string;
        used += countTokens(this.lang, pieces[i] as string);
      }
      return out;
    }
    let out = '';
    let used = 0;
    for (const piece of complete) {
      used += countTokens(this.lang, piece);
      if (used > this.budget.tokens) break;
      out += piece;
    }
    return out;
  }
}

/* ───────────────────────────── the turn ───────────────────────────── */

export interface TurnInput {
  task: TaskContent;
  history: ChatMessage[];
  learnerSaid: string;
  state: LearnerState;
  context: LearnerContext;
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
}

export async function taskTurn(ctx: Ctx, input: TurnInput): Promise<TaskTurnResult> {
  const model = ctx.model;
  if (!model)
    throw new TutorError(
      'needs-model',
      'A conversation task needs a connected model.',
      NEEDS_MODEL_HINT,
    );
  const { task, state, context, signal } = input;
  const lang = context.lang;
  const scenario = task.scenario;
  const transcript = toTranscript(task, input.history, input.learnerSaid);
  const budget = talkBudget(lang, context.level, transcript);
  const brief: TurnBrief = {
    lang,
    variety: varietyOf(lang, 'conversation', scenario.variety),
    systemPrompt: task.systemPrompt,
    transcript,
    maxWords: budget.tokens,
    steps: scenario.successCriteria.length,
  };

  const stream = new ReplyStream(lang, budget, input.onDelta);
  let streamError: unknown;
  try {
    const options = { messages: turnPrompt.build(brief), temperature: 0.7, maxTokens: 600, signal };
    if (model.capabilities.streaming)
      for await (const chunk of model.streamText(options)) stream.push(chunk);
    else stream.push(await model.generateText(options));
  } catch (error) {
    if (isAbort(error) || signal?.aborted) throw error;
    streamError = error;
  }
  let reply = stream.finish();
  const parsed = parseTurn(stream.text);

  if (!reply && !streamError) {
    // Nothing fit: either the first sentence blew the budget, or the model gave no line at all.
    const tooLong = budget.strict ? parsed.reply : '';
    const retry = await attempt(() =>
      model.generateText({
        messages: tooLong
          ? turnPrompt.shorten(brief, firstSentence(tooLong))
          : turnPrompt.lineOnly(brief),
        temperature: 0.5,
        maxTokens: 200,
        signal,
      }),
    );
    const line = retry ? visibleReply(retry, true) : '';
    if (tooLong) {
      const original = firstSentence(tooLong);
      reply =
        line && countTokens(lang, line) < countTokens(lang, original)
          ? firstSentenceWithin(lang, line, budget.tokens)
          : original;
    } else
      reply = line
        ? firstSentenceWithin(lang, line, budget.strict ? budget.tokens : BEGINNER_REPLY_TOKENS * 2)
        : '';
    if (reply) input.onDelta?.(reply);
  }
  if (!reply) {
    if (streamError) throw streamError;
    throw new ModelError(
      'bad-output',
      'The model did not produce a reply for this turn.',
      'Try sending your message again. If this keeps happening, a stronger model will hold a conversation better.',
    );
  }

  // Progress accumulates within a task: a step that has happened stays happened — unless the
  // judge, asked to confirm the finish, finds less; then its stricter reading replaces the claim.
  const steps = scenario.successCriteria.length;
  const key = `${task.systemPrompt}\n${task.opening.text}`;
  const learnerTurns = transcript.filter((t) => t.who === 'learner').length;
  const before = ctx.taskProgress.get(key);
  const carried =
    before && before.learnerTurns < learnerTurns && before.met.length === steps
      ? before.met
      : Array.from({ length: steps }, () => false);
  let criteriaMet = carried.map((met, i) => met || !!parsed.done?.includes(i + 1));
  let understood = parsed.understood;
  const claimsGoal = steps > 0 && criteriaMet.every(Boolean);
  // The judge is called when the state block is missing — and to confirm the finish line, because
  // small models over-report progress and ending a task early is worse than one more small call.
  if (parsed.done === undefined || claimsGoal) {
    const judged = await judgeTask(
      model,
      lang,
      scenario,
      [...transcript, { who: 'tutor', text: reply }],
      signal,
    );
    if (judged)
      criteriaMet = claimsGoal
        ? criteriaMet.map((_, i) => judged.done.includes(i + 1))
        : criteriaMet.map((met, i) => met || judged.done.includes(i + 1));
    understood ??= judged?.understood;
  }
  ctx.taskProgress.delete(key);
  ctx.taskProgress.set(key, { met: criteriaMet, learnerTurns });
  while (ctx.taskProgress.size > 8)
    ctx.taskProgress.delete(ctx.taskProgress.keys().next().value as string);

  // The model's translation is kept only when it describes exactly the line we kept.
  const sentence = await ctx.annotator.sentence(lang, reply, state, {
    en: parsed.reply === reply ? parsed.en : undefined,
    names: CHARACTER_NAMES[lang],
    variety: brief.variety,
  });

  const result: TaskTurnResult = {
    reply: sentence,
    goalMet: steps > 0 && criteriaMet.every(Boolean),
    criteriaMet,
  };
  // At most one in-flow correction, and only when meaning was blocked (rule 7).
  if (
    understood === false &&
    parsed.meant &&
    normKey(lang, parsed.meant) !== normKey(lang, input.learnerSaid)
  ) {
    result.inflow = { recast: parsed.meant };
  }
  return result;
}

function firstSentence(text: string): string {
  return (splitSentences(text)[0] ?? text).trim();
}

/** Leading whole sentences of `text` that fit in `budget` tokens (always at least the first). */
function firstSentenceWithin(lang: LangCode, text: string, budget: number): string {
  let out = '';
  let used = 0;
  for (const piece of splitSentences(text)) {
    used += countTokens(lang, piece);
    if (out && used > budget) break;
    out += piece;
  }
  return out.trim();
}

/** Accent-, case- and punctuation-insensitive form used to check that a quote really occurs in a transcript. */
export function loose(lang: LangCode, text: string): string {
  let s = normKey(lang, text);
  // Combining marks are vowel signs in Indic scripts, so they are only stripped for Latin script.
  if (LANGUAGES[lang].script === 'latin') s = s.normalize('NFD').replace(/\p{M}/gu, '');
  return s.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

/** Does `quote` occur in any of `lines` (either way round, ignoring accents, case and punctuation)? */
export function quoted(lang: LangCode, lines: readonly string[], quote: string): boolean {
  const q = loose(lang, quote.replace(/^\s*(?:TUTOR|LEARNER|YOU)\s*[:：]/i, ''));
  if (q.length < 2) return false;
  return lines.some((line) => {
    const l = loose(lang, line);
    return l.length > 0 && (l.includes(q) || (l.length >= 6 && q.includes(l)));
  });
}

/**
 * Small structured call: which goal steps have happened, and was the last learner message
 * understandable? A step counts only if the model quotes a line that really is in the transcript.
 */
export async function judgeTask(
  model: TutorModel,
  lang: LangCode,
  scenario: TaskScenario,
  transcript: Transcript,
  signal?: AbortSignal,
): Promise<{ done: number[]; understood: boolean } | undefined> {
  const out = await attempt(() =>
    ask(model, {
      id: judgePrompt.id,
      messages: judgePrompt.build(scenario, transcript),
      schema: judgePrompt.schema,
      temperature: 0,
      maxTokens: 400,
      signal,
    }),
  );
  if (!out) return undefined;
  const steps = scenario.successCriteria.length;
  const lines = transcript.map((t) => t.text);
  const done = out.checks
    .filter((c) => c.done && quoted(lang, lines, c.evidence ?? ''))
    .map((c) => Math.round(c.step))
    .filter((n) => n >= 1 && n <= steps);
  return { done: [...new Set(done)], understood: out.understood };
}
