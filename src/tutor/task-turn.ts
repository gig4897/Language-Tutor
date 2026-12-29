/**
 * One learner turn in a live task (rules 6 and 7).
 *
 * The model streams its in-character line followed by a small plain-text state block (see
 * prompts/task.ts). This file:
 *   • streams only the line to the UI — never the state block, role labels or "thinking";
 *   • holds the tutor to its talk budget (from A2: at most 2× the learner's tokens in the task);
 *   • parses the state block leniently, and if it is missing makes one small judge call;
 *   • never shows a price or time that contradicts the scenario's facts (see facts.ts);
 *   • never waits on bookkeeping: state block and goal check are time-limited, and what they
 *     could not settle is judged on the next turn;
 *   • never corrects in flow, except to pass on a single recast when meaning was blocked;
 *   • does not pass off half a line as the reply: when the stream breaks off mid-sentence the
 *     finished sentences are kept, or the line is asked for once more; the same when the model
 *     reports that it ran into the token limit;
 *   • makes one short, bounded attempt to put right a word no pack knows (a model's typo),
 *     keeping the line as it was unless the repair is a spelling change and nothing else.
 */
import { LANGUAGES, ModelError } from '@/contracts';
import type {
  ChatMessage,
  GenerateOptions,
  LangCode,
  LearnerContext,
  LearnerState,
  TaskContent,
  TaskScenario,
  TaskTurnResult,
  TutorModel,
} from '@/contracts';
import { ask, attempt, capFor, within } from './ctx';
import type { Ctx } from './ctx';
import { isAbort, NEEDS_MODEL_HINT, TutorError } from './errors';
import { factCheckFor } from './facts';
import { varietyOf } from './prompts/shared';
import { judgePrompt, LEARNER, STATE_MARK, turnPrompt, YOU } from './prompts/task';
import type { TurnBrief } from './prompts/task';
import { CHARACTER_NAMES, STALL } from './strings';
import { countTokens, normKey } from './text';
import { clamp, cleanLine, ENDS_A_SENTENCE, splitSentences, wholeSentences } from './util';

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
const LEAD_LABEL = new RegExp(
  `^(?:\\*\\*)?(?:${YOU}|TUTOR|ASSISTANT|REPLY|CHARACTER)(?:\\*\\*)?\\s*[:：]\\s*(?:\\*\\*)?\\s*`,
  'i',
);
/** The character starting a second line of its own, or a rule (some models end every line with "---"). */
const SECOND_LINE = new RegExp(`\\n[\\s>*_#-]*${YOU}[*_]*\\s*[:：]|[ \\t]*-{3,}`, 'i');
const INLINE_LEARNER = new RegExp(`\\s${LEARNER}\\s*[:：]`);
const STATE_START = /^[ \t>*_#-]*(?:en|done|understood|meant)[ \t*_]*[:=]/i;

/** How a model may label the learner's lines: "LEARNER:", or the role itself ("Hotel guest:"). */
export interface LearnerMarks {
  words: string[];
  /** The label at the very start of a text. */
  start: RegExp;
  /** The label at the start of a later line. */
  next: RegExp;
}

export function learnerMarks(role?: string): LearnerMarks {
  const words = [LEARNER.toLowerCase(), `the ${LEARNER.toLowerCase()}`];
  // "a customer at the counter" → "customer"; "a hotel guest who…" → "hotel guest", "guest".
  const head = (role ?? '')
    .toLowerCase()
    .replace(/^(?:an?|the|you are|you)\s+/, '')
    .split(/[,;:(]|\s(?:at|in|who|whose|of|from|on|with|to|for|and|\p{L}+ing)\s/u)[0]
    ?.trim();
  if (head && head.length <= 30) {
    const last = head.split(/\s+/).at(-1) as string;
    for (const w of [head, last]) if (w.length > 2 && !words.includes(w)) words.push(w, `the ${w}`);
  }
  const any = words
    .slice()
    .sort((x, y) => y.length - x.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s+'))
    .join('|');
  return {
    words,
    start: new RegExp(`^[\\s>*_#-]*(?:${any})[*_]*\\s*[:：]`, 'iu'),
    next: new RegExp(`\\n[\\s>*_#-]*(?:${any})[*_]*\\s*[:：]`, 'iu'),
  };
}
const ANY_LEARNER = learnerMarks();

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

/**
 * Where the visible line ends: at the state mark (or any line starting with "#"), a state label
 * on its own line, a "---" rule, or a label that starts someone's next line.
 */
function cutIndex(text: string, marks: LearnerMarks): number {
  const found = [
    text.indexOf(STATE_MARK),
    text.search(/\n[ \t]*#/),
    text.search(marks.next),
    text.search(INLINE_LEARNER),
    text.search(SECOND_LINE),
    text.search(STATE_LINE),
  ].filter((i) => i >= 0);
  return found.length ? Math.min(...found) : -1;
}

/** Common English words that are not words of Spanish, French or Portuguese. */
const ENGLISH = new Set(
  (
    "the is are was were should would could will must can i i'm i'll i'd my they they're their them his her we we're our " +
    "it it's its this that these those of to and with not have has had in at so because since what when which how " +
    'learner user student customer asked asks asking said says saying want wants wanted wanting need needs respond ' +
    'responding response reply replying answer answering stay staying keep character ordered ordering greeted ' +
    "let let's think here here's now first next okay simple short spanish french portuguese chinese hindi arabic bengali english"
  ).split(' '),
);
const FILLER = new Set([
  'ok',
  'okay',
  'alright',
  'sure',
  'hmm',
  'well',
  'right',
  'great',
  'thinking',
]);
/** Words looked at to tell English commentary from the line itself: fixed, so a verdict never changes mid-stream. */
const VERDICT_WORDS = 4;
const SEGMENT_END = /[.!?…।॥؟]+["'»”’)\]*]*(?=\s)|[。！？]+|[:：](?=[\s"“«])|\n/u;

/**
 * Where the character's line starts. Some models open with their reasoning, in English ("The
 * learner asked… I should stay in character…"), or with the learner's line; both are skipped —
 * but only when a line in another language follows, so a reply that is all English stays visible
 * as what it is. Returns null while the stream has not shown enough to decide.
 */
function replyStart(text: string, final: boolean, marks: LearnerMarks): number | null {
  let at = 0;
  let keep: number | undefined; // what to show if no other line follows
  let filler: number | undefined;
  for (;;) {
    at += /^(?:\s|-{3,})*/.exec(text.slice(at))?.[0].length ?? 0;
    const rest = text.slice(at);
    if (!rest) return final ? (keep ?? at) : null;
    if (rest.startsWith('#') || (at > 0 && STATE_START.test(rest))) return keep ?? at;
    if (marks.start.test(rest)) {
      const lineEnd = rest.indexOf('\n');
      if (lineEnd < 0) return final ? (keep ?? text.length) : null;
      at += lineEnd + 1;
      continue;
    }
    const label = LEAD_LABEL.exec(rest);
    if (label) return at + label[0].length;
    const direction = /^\*(?!\*)[^*\n]{1,60}\*/.exec(rest);
    if (direction) {
      at += direction[0].length;
      continue;
    }

    const end = SEGMENT_END.exec(rest);
    const segment = end ? rest.slice(0, end.index + end[0].length) : rest;
    const firstLetter = /\p{L}/u.exec(segment)?.[0];
    if (firstLetter && !/\p{Script=Latin}/u.test(firstLetter)) return filler ?? at;
    const words = (segment.toLowerCase().match(/[\p{L}\p{M}'’]+/gu) ?? []).map((w) =>
      w.replace(/’/g, "'").replace(/^'+|'+$/g, ''),
    );
    const whole = !!end || final;
    if (!whole && words.length <= VERDICT_WORDS) return null; // the last word may be half written
    const sample = words.slice(0, VERDICT_WORDS);
    const hits = sample.filter((w) => ENGLISH.has(w)).length;
    if (hits >= 2 && hits * 2 >= sample.length) filler = undefined;
    else if (whole && words.length === 1 && FILLER.has(words[0] as string)) filler ??= at;
    else return filler ?? at;
    keep ??= at;
    if (!end) return final ? keep : null;
    at += segment.length;
  }
}

/** The raw output split into the character's line so far and what follows it. */
function readReply(
  raw: string,
  final: boolean,
  marks: LearnerMarks,
): { line: string; block: string; closed: boolean } {
  const open = { line: '', block: '', closed: false };
  const unthought = stripThinking(raw, final);
  if (unthought === null) return open;
  let text = unthought.trimStart();
  // Wait for enough text to tell a role label ("YOU:") from the line itself.
  if (!final && text.length < 12 && !text.includes('\n')) return open;
  const start = replyStart(text, final, marks);
  if (start === null) return open;
  text = text.slice(start).replace(/^["“«]+/u, '');

  const cut = cutIndex(text, marks);
  if (cut >= 0)
    return { line: tidy(text.slice(0, cut), true), block: text.slice(cut), closed: true };
  if (final) return { line: tidy(text, true), block: '', closed: true };

  // Hold back anything that could still turn out to be the start of the state block or a label…
  let safe = text.replace(/#{1,2}$/, '').replace(/[ \t]*-+$/, '');
  const lastBreak = safe.lastIndexOf('\n');
  if (lastBreak >= 0) {
    const tail = safe
      .slice(lastBreak + 1)
      .replace(/^[\s>*_#-]+/, '')
      .toLowerCase();
    const markers = [...LABELS, YOU.toLowerCase(), ...marks.words];
    if (
      markers.some(
        (m) => `${m}:`.startsWith(tail) || (tail.length < m.length + 10 && tail.startsWith(m)),
      )
    )
      safe = safe.slice(0, lastBreak);
  }
  for (let n = LEARNER.length; n > 0; n--) {
    if (!safe.endsWith(` ${LEARNER.slice(0, n)}`)) continue;
    safe = safe.slice(0, -n - 1);
    break;
  }
  // …and an unfinished *stage direction* or markdown marker.
  if ((safe.match(/\*/g)?.length ?? 0) % 2 === 1) safe = safe.slice(0, safe.lastIndexOf('*'));
  return { line: tidy(safe, false), block: '', closed: false };
}

/** The part of the raw stream that is safe to show so far. Monotonic: it only ever grows. */
export function visibleReply(
  raw: string,
  final: boolean,
  marks: LearnerMarks = ANY_LEARNER,
): string {
  return readReply(raw, final, marks).line;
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

export function parseTurn(raw: string, marks: LearnerMarks = ANY_LEARNER): TurnState {
  const { line: reply, block } = readReply(raw, true, marks);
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
 * then taken back. With a `check` it also releases whole sentences only, and stops at the first
 * one that fails it.
 */
export class ReplyStream {
  private raw = '';
  private shown = '';
  private isClosed = false;
  private failed: string | undefined;

  constructor(
    private readonly lang: LangCode,
    private readonly budget: TalkBudget,
    private readonly onDelta?: (text: string) => void,
    private readonly marks: LearnerMarks = ANY_LEARNER,
    private readonly check?: (sentence: string) => boolean,
  ) {}

  get text(): string {
    return this.raw;
  }
  /** What has been released so far. */
  get released(): string {
    return this.shown;
  }
  /** True once the character's line is complete and only bookkeeping can follow. */
  get closed(): boolean {
    return this.isClosed;
  }
  /** The sentence that failed the check, if one did; nothing from it on was released. */
  get rejected(): string | undefined {
    return this.failed;
  }

  push(chunk: string): void {
    this.raw += chunk;
    this.release(false);
  }

  /**
   * Flush at end of stream; returns the final released line. When the model was `cutOff` before
   * the line was complete, a sentence still being written is not released.
   */
  finish(cutOff = false): string {
    this.release(true, cutOff && !this.isClosed);
    return this.shown.trim();
  }

  private release(final: boolean, cutOff = false): void {
    const { line, closed } = readReply(this.raw, final, this.marks);
    this.isClosed = closed;
    const allowed = this.withinBudget(line, closed && !cutOff, cutOff);
    if (allowed.length > this.shown.length && allowed.startsWith(this.shown)) {
      const delta = allowed.slice(this.shown.length);
      this.shown = allowed;
      this.onDelta?.(delta);
    }
  }

  private withinBudget(visible: string, final: boolean, wholeOnly = false): string {
    this.failed = undefined;
    const pieces = splitSentences(visible);
    const { strict, tokens } = this.budget;
    let usable = pieces;
    if (strict || this.check || wholeOnly) {
      // The last piece is still being written unless the line is over or it ends a sentence
      // ("Son 3." may yet become "Son 3.50 pesos").
      const ended =
        /[.!?…。！？।॥؟]["'»”’)\]]*\s*$/u.test(visible) && !/\p{Nd}\.\s*$/u.test(visible);
      if (!final && !ended) usable = pieces.slice(0, -1);
    }
    let out = '';
    let used = 0;
    for (const piece of usable) {
      const n = countTokens(this.lang, piece);
      // Strict: stop before the sentence that breaks the budget. Beginners: after the one that passes it.
      if (strict ? used + n > tokens : out && used >= tokens) break;
      if (this.check && !this.check(piece)) {
        this.failed = piece.trim();
        break;
      }
      out += piece;
      used += n;
    }
    return out;
  }
}

/**
 * Feed the model's stream into `stream`. Once the character's line is complete the learner has
 * their reply; the state block behind it gets `stateMs` more, then the request is dropped.
 * Resolves to true when the block was cut short.
 */
async function pump(
  model: TutorModel,
  options: Pick<GenerateOptions, 'messages' | 'temperature' | 'maxTokens' | 'onFinish'>,
  stream: ReplyStream,
  stateMs: number,
  signal?: AbortSignal,
  onClosed?: () => void,
): Promise<boolean> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: Promise<'late'> | undefined;
  try {
    const chunks = model
      .streamText({ ...options, signal: controller.signal })
      [Symbol.asyncIterator]();
    for (;;) {
      const next = chunks.next();
      const got = deadline ? await Promise.race([next, deadline]) : await next;
      if (got === 'late') {
        next.catch(() => undefined);
        controller.abort();
        void chunks.return?.().catch(() => undefined);
        return true;
      }
      if (got.done) return false;
      stream.push(got.value);
      if (!deadline && stream.closed) {
        deadline = new Promise((resolve) => {
          timer = setTimeout(() => resolve('late'), stateMs);
        });
        onClosed?.();
      }
    }
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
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
  /**
   * Called once, when the character's line is on screen in full and only bookkeeping remains
   * (the state block, the goal check — up to `stateMs + judgeMs` more). The learner can start
   * their next turn from here; the returned result still decides what the turn settled.
   * (Beyond the Tutor contract.)
   */
  onReplyEnd?: () => void;
  signal?: AbortSignal;
}

/** Identifies one live task in the session's progress memory. */
export function taskKey(task: TaskContent): string {
  return `${task.systemPrompt}\n${task.opening.text}`;
}

/** After this many goal checks too slow to finish, the task stops asking; the debrief judges the whole conversation. */
export const MAX_JUDGE_TIMEOUTS = 2;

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

  const marks = learnerMarks(scenario.learnerRole);
  // The scenario's facts are fixed: a sentence that contradicts a price or time is never shown.
  const agrees = factCheckFor(scenario, transcript);
  const cancelled = () => {
    if (signal?.aborted) throw new ModelError('aborted', 'The turn was cancelled.');
  };
  const say = (text: string, before = '') => {
    const delta = before && lang !== 'zh' ? ` ${text}` : text;
    input.onDelta?.(delta);
    return before + delta;
  };

  const stream = new ReplyStream(lang, budget, input.onDelta, marks, agrees);
  let ended = false;
  const replyEnd = () => {
    if (ended) return;
    ended = true;
    try {
      input.onReplyEnd?.();
    } catch {
      /* a listener must not break the turn */
    }
  };
  let streamError: unknown;
  let late = false;
  let truncated = false;
  try {
    const options = {
      messages: turnPrompt.build(brief),
      temperature: 0.7,
      maxTokens: capFor(lang, 600),
      onFinish: (info: { truncated: boolean }) => {
        truncated = info.truncated;
      },
    };
    if (model.capabilities.streaming)
      late = await pump(model, options, stream, ctx.limits.stateMs, signal, () => {
        // The line is complete and shown as written: say so while the state block is still coming.
        // (A line held back — over budget, or wrong about a fact — is settled further down.)
        if (stream.released.trim() && !stream.rejected) replyEnd();
      });
    else stream.push(await model.generateText({ ...options, signal }));
  } catch (error) {
    if (isAbort(error) || signal?.aborted) throw error;
    streamError = error;
  }
  // Was the line followed by its state block (or anything else that ends it)? Asked before
  // `finish`, which closes whatever has arrived.
  const sealed = stream.closed;
  // The token limit was reached inside the line itself (not in the bookkeeping after it).
  const cutOff = truncated && !sealed;
  let reply = stream.finish(cutOff);
  const parsed = parseTurn(stream.text, marks);
  if (cutOff) parsed.reply = wholeSentences(parsed.reply, true);
  // Cut short before "done": whatever stands in "en" may be half a translation.
  if ((late || truncated) && parsed.done === undefined) delete parsed.en;

  const wrong = stream.rejected;
  // A line that broke off: the stream failed part-way, or it stopped with neither an end to the
  // sentence nor the state block this model has been sending. Half a word is not a reply
  // ("أَهْلًا بِ"): the finished sentences are kept; with none, the line is asked for once more.
  const brokeOff = cutOff
    ? !wrong && (reply ? wholeSentences(reply, true) !== reply : !parsed.reply)
    : !!reply &&
      !sealed &&
      !wrong &&
      !ENDS_A_SENTENCE.test(reply) &&
      (!!streamError || ctx.habits.sealed >= SEALED_HABIT);
  if (sealed) ctx.habits.sealed++;
  if (brokeOff) {
    let mended = wholeSentences(reply, cutOff);
    if (!mended) {
      const raw = await within(
        ctx.limits.factRepairMs,
        (s) =>
          askLine(
            model,
            {
              messages: turnPrompt.lineOnly(brief),
              temperature: 0.5,
              maxTokens: capFor(lang, 200),
              signal: s,
            },
            marks,
          ),
        signal,
      );
      cancelled();
      const line = raw
        ? firstSentenceWithin(
            lang,
            raw,
            budget.strict ? budget.tokens : BEGINNER_REPLY_TOKENS * 2,
          )
        : '';
      if (line && (!agrees || agrees(line))) mended = line;
    }
    if (mended) {
      // The result carries the whole line; the UI swaps it in for the half that was streamed.
      if (stream.released) reply = mended;
      else reply = say(mended);
      streamError = undefined;
    } else if (streamError) throw streamError;
    else if (cutOff) throw noReply();
  }

  if (wrong && !streamError) {
    // One cheap, bounded repair of the sentence that got a fact wrong; failing that it is dropped.
    const raw = await within(
      ctx.limits.factRepairMs,
      (s) =>
        askLine(
          model,
          {
            messages: turnPrompt.fixFact(brief, wrong, scenario.tutorFacts),
            temperature: 0.2,
            maxTokens: capFor(lang, 120),
            signal: s,
          },
          marks,
        ),
      signal,
    );
    cancelled();
    const fixed = raw ? firstSentenceWithin(lang, raw, 0) : '';
    const room = Math.max(countTokens(lang, wrong), budget.tokens - countTokens(lang, reply));
    if (fixed && agrees?.(fixed) && countTokens(lang, fixed) <= room) reply = say(fixed, reply);
    else if (!reply) reply = say(STALL[lang]);
  } else if (!reply && !streamError) {
    // Nothing fit: either the first sentence blew the budget, or the model gave no line at all.
    const tooLong = budget.strict ? parsed.reply : '';
    const retry = await attempt(() =>
      askLine(
        model,
        {
          messages: tooLong
            ? turnPrompt.shorten(brief, firstSentence(tooLong))
            : turnPrompt.lineOnly(brief),
          temperature: 0.5,
          maxTokens: capFor(lang, 200),
          signal,
        },
        marks,
      ),
    );
    const line = retry ?? '';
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
    if (reply) reply = say(agrees && !agrees(reply) ? STALL[lang] : reply);
  }
  if (!reply) {
    if (streamError) throw streamError;
    throw noReply();
  }
  // Whatever was repaired or re-asked, the line is final now; what follows is the goal check.
  replyEnd();
  // … and, alongside it, one look at the spelling. It never holds the turn longer than the
  // goal check would on its own by more than `spellMs`.
  const spelling = mendSpelling(ctx, model, brief, state, reply, scenario, transcript, signal);

  // Progress accumulates within a task: a step that has happened stays happened — unless the
  // judge, asked to confirm the finish, finds less; then its stricter reading replaces the claim.
  const steps = scenario.successCriteria.length;
  const key = taskKey(task);
  const learnerTurns = transcript.filter((t) => t.who === 'learner').length;
  const last = ctx.taskProgress.get(key);
  const before =
    last && last.learnerTurns < learnerTurns && last.met.length === steps ? last : undefined;
  const carried = before?.met ?? Array.from({ length: steps }, () => false);
  let criteriaMet = carried.map((met, i) => met || !!parsed.done?.includes(i + 1));
  let understood = parsed.understood;
  let judgeTimeouts = (before?.judgeTimeouts ?? 0) + (late ? 1 : 0);
  let judgeOwed = false;
  const claimsGoal = steps > 0 && criteriaMet.every(Boolean);
  // The judge is called when the state block is missing, when the last check ran out of time —
  // and to confirm the finish line, because small models over-report progress and ending a task
  // early is worse than one more small call.
  if (steps > 0 && (parsed.done === undefined || claimsGoal || before?.judgeOwed)) {
    let answered = false;
    // A model too slow to finish its state block will not finish a judgement either.
    const judged =
      late || judgeTimeouts >= MAX_JUDGE_TIMEOUTS
        ? undefined
        : await within(
            ctx.limits.judgeMs,
            async (s) => {
              const lines: Transcript = [...transcript, { who: 'tutor', text: reply }];
              const out = await judgeTask(model, lang, scenario, lines, s);
              answered = true;
              return out;
            },
            signal,
          );
    cancelled();
    if (judged)
      criteriaMet = claimsGoal
        ? criteriaMet.map((_, i) => judged.done.includes(i + 1))
        : criteriaMet.map((met, i) => met || judged.done.includes(i + 1));
    else if (!answered) {
      // State unknown: look again next turn. An unconfirmed finish is not announced, unless the
      // model keeps claiming it and is too slow to be checked at all.
      if (!late && judgeTimeouts < MAX_JUDGE_TIMEOUTS) judgeTimeouts++;
      judgeOwed = true;
      if (claimsGoal && !(before?.judgeOwed && judgeTimeouts >= MAX_JUDGE_TIMEOUTS))
        criteriaMet = carried;
    }
    understood ??= judged?.understood;
  }
  ctx.taskProgress.delete(key);
  ctx.taskProgress.set(key, { met: criteriaMet, learnerTurns, judgeOwed, judgeTimeouts });
  while (ctx.taskProgress.size > 8)
    ctx.taskProgress.delete(ctx.taskProgress.keys().next().value as string);

  // The model's translation is kept only when it describes exactly the line we kept (a
  // corrected spelling does not change what the line means).
  const translated = parsed.reply === reply;
  reply = await spelling;
  cancelled();
  const sentence = await ctx.annotator.sentence(lang, reply, state, {
    en: translated ? parsed.en : undefined,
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

const noReply = () =>
  new ModelError(
    'bad-output',
    'The model did not produce a reply for this turn.',
    'Try sending your message again. If this keeps happening, a stronger model will hold a conversation better.',
  );

/** How many sealed turns it takes before a missing state block counts as a sign of a cut. */
const SEALED_HABIT = 1;

/**
 * One more try at the character's line, as plain text. If the token limit cuts that short too,
 * only its finished sentences are returned ('' when there are none).
 */
async function askLine(
  model: TutorModel,
  options: { messages: ChatMessage[]; temperature: number; maxTokens: number; signal?: AbortSignal },
  marks: LearnerMarks,
): Promise<string> {
  let truncated = false;
  const raw = await model.generateText({
    ...options,
    onFinish: (info) => {
      truncated = info.truncated;
    },
  });
  const line = visibleReply(raw, true, marks);
  return truncated && !readReply(raw, false, marks).closed ? wholeSentences(line, true) : line;
}

/** More unknown words than this in one line is not a typo: it is a line the packs cannot read. */
const MAX_SUSPECT_WORDS = 2;
const MIN_SUSPECT_LETTERS = 4;
/** Fewer words than this say too little about what language a line is in. */
const MIN_WORDS_TO_JUDGE = 4;
/** Lines asked for again to no avail before the packs, not the model, are taken to be the limit. */
const MAX_UNREADABLE = 2;

/**
 * A word of the tutor's line that is in neither the word list nor the dictionary, and is not a
 * name or a number, is probably a typo ("baguettte"). One short call asks for the spelling to
 * be put right. The repaired line is used only if it is the same line — the same words in the
 * same places — except for those words, each now a word the packs know and close to what was
 * written. Otherwise the line stays as it was, and the words are not asked about again.
 * Never throws and never takes longer than `limits.spellMs`.
 *
 * A line in which most words are unknown is another matter: it is not in the language at all
 * (a model's working notes that leaked into its answer: `er à Rennes !" (14 words). Fits < 30
 * words constraint.`). Then the line is asked for once more, on its own, and used if it reads
 * as the language; that call may take up to `limits.factRepairMs`.
 */
export async function mendSpelling(
  ctx: Ctx,
  model: TutorModel,
  brief: TurnBrief,
  state: LearnerState,
  line: string,
  scenario: TaskScenario,
  transcript: Transcript,
  signal?: AbortSignal,
): Promise<string> {
  const lang = brief.lang;
  try {
    const names = CHARACTER_NAMES[lang];
    const read = (text: string) => ctx.annotator.sentence(lang, text, state, { names });
    const unknown = (t: { isWord: boolean; known: boolean; gloss?: string; itemIds: string[] }) =>
      t.isWord && !t.known && !t.gloss && t.itemIds.length === 0;
    const before = (await read(line)).tokens;
    // Words of the scenario (places, the character's name) and anything the learner said are
    // not the model's typos.
    const given = new Set<string>();
    const mentioned = [
      scenario.tutorRole,
      scenario.learnerRole,
      scenario.setting.place,
      scenario.setting.scene,
      ...scenario.tutorFacts,
      ...scenario.usefulChunks.map((chunk) => chunk.text),
      ...transcript.filter((t) => t.who === 'learner').map((t) => t.text),
    ].join(' ');
    for (const word of mentioned.match(/[\p{L}\p{M}\p{N}'’-]+/gu) ?? []) given.add(normKey(lang, word));
    const latin = LANGUAGES[lang].script === 'latin';
    const suspects = before.filter((t) => {
      if (!unknown(t)) return false;
      const key = normKey(lang, t.surface);
      if ((t.surface.match(/\p{L}/gu)?.length ?? 0) < (lang === 'zh' ? 2 : MIN_SUSPECT_LETTERS)) return false;
      if (latin && /^\p{Lu}/u.test(t.surface)) return false; // most likely a name
      return !given.has(key) && !ctx.habits.spelledAsMeant.has(`${lang}:${key}`);
    });
    const all = before.filter((t) => t.isWord);
    const unread = (tokens: typeof before) => tokens.filter((t) => unknown(t) && !given.has(normKey(lang, t.surface))).length;
    if (
      all.length >= MIN_WORDS_TO_JUDGE &&
      unread(before) * 2 > all.length &&
      ctx.habits.unreadable < MAX_UNREADABLE
    ) {
      const raw = await within(
        ctx.limits.factRepairMs,
        (s) =>
          askLine(
            model,
            {
              messages: turnPrompt.lineOnly(brief),
              temperature: 0.5,
              maxTokens: capFor(lang, 200),
              signal: s,
            },
            learnerMarks(scenario.learnerRole),
          ),
        signal,
      );
      const again = raw
        ? firstSentenceWithin(lang, raw, brief.maxWords)
        : '';
      if (!again) return line;
      const words = (await read(again)).tokens.filter((t) => t.isWord);
      if (words.length > 0 && unread(words) * 2 <= words.length) return again;
      ctx.habits.unreadable++;
      return line;
    }
    if (suspects.length === 0 || suspects.length > MAX_SUSPECT_WORDS) return line;
    const asMeant = () => {
      for (const t of suspects) ctx.habits.spelledAsMeant.add(`${lang}:${normKey(lang, t.surface)}`);
      return line;
    };

    const raw = await within(
      ctx.limits.spellMs,
      (s) =>
        askLine(
          model,
          {
            messages: turnPrompt.fixSpelling(
              brief,
              line,
              suspects.map((t) => t.surface),
            ),
            temperature: 0,
            maxTokens: capFor(lang, 200),
            signal: s,
          },
          learnerMarks(scenario.learnerRole),
        ),
      signal,
    );
    if (raw === undefined) return line; // too slow or failed: nothing learned about the words
    const fixed = cleanLine(raw);
    if (!fixed || fixed === line) return asMeant();

    // Spelling only: every token as it was, except the suspects — and those now known words.
    const after = (await read(fixed)).tokens;
    if (after.length !== before.length) return asMeant();
    let changed = 0;
    for (let i = 0; i < before.length; i++) {
      const was = before[i]!;
      const now = after[i]!;
      if (was.surface === now.surface) continue;
      if (!suspects.includes(was) || !now.isWord || unknown(now)) return asMeant();
      if (editDistance(normKey(lang, was.surface), normKey(lang, now.surface)) > 2) return asMeant();
      changed++;
    }
    return changed > 0 ? fixed : asMeant();
  } catch {
    return line;
  }
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        (prev[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = row;
  }
  return prev[b.length] as number;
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
      maxTokens: capFor(lang, 400),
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
