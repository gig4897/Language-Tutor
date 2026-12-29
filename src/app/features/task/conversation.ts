/**
 * The task conversation as plain data and pure functions: the transcript reducer, the history
 * handed to the tutor, the hint ladder, and the events a finished task turns into.
 *
 * Nothing here touches React, the model or the microphone, so every rule can be tested directly:
 *   • a failed turn keeps the learner's words and can be retried or edited (never lost);
 *   • the task ends when the goal is met or the turn budget is spent;
 *   • a hint is a nudge (a start, then a phrase) and is recorded as help;
 *   • help means the goal no longer counts as unassisted evidence of ability.
 */
import type {
  ActivityPlan,
  ChatMessage,
  LangCode,
  LearnerState,
  NewEvent,
  Sentence,
  TaskContent,
  TaskDebrief,
  TaskTurnResult,
  Text,
} from '@/contracts';
import { record } from '@/engine';
import type { SpokenTiming } from './shared/Composer';
import type { Failure } from './shared/failure';

/* ───────────────────────────── transcript ───────────────────────────── */

export interface LearnerLine {
  id: number;
  who: 'learner';
  text: string;
  via: 'spoke' | 'typed';
  speech?: SpokenTiming;
  /** A hint was on screen when this was sent. */
  hinted: boolean;
  /** waiting: sent, reply not here yet · answered · failed: the reply did not arrive. */
  status: 'waiting' | 'answered' | 'failed';
  /** The single in-flow recast, when the tutor could not follow what was meant (rule 7). */
  recast?: { recast: string; note?: string };
}

export interface TutorLine {
  id: number;
  who: 'tutor';
  text: string;
  sentence: Sentence;
  /** Goal steps (indexes) that this reply confirmed. */
  newlyMet: number[];
}

export type Line = LearnerLine | TutorLine;
export type EndReason = 'goal' | 'budget' | 'learner';

export interface ConversationState {
  lines: Line[];
  /** The learner line whose reply is on its way. */
  pendingId: number | null;
  /** The reply so far, as it streams in. */
  streamed: string;
  failure: (Failure & { lineId: number }) | null;
  criteriaMet: boolean[];
  ended: EndReason | null;
  nextId: number;
}

export type ConversationAction =
  | { type: 'send'; text: string; via: 'spoke' | 'typed'; speech?: SpokenTiming; hinted: boolean }
  | { type: 'delta'; text: string }
  | { type: 'reply'; result: TaskTurnResult; maxTurns: number }
  | { type: 'fail'; failure: Failure }
  | { type: 'retry' }
  /** Take the unanswered line back out of the transcript (cancel, or edit after a failure). */
  | { type: 'withdraw' }
  | { type: 'end'; by: EndReason };

export function startConversation(content: TaskContent): ConversationState {
  const opening: TutorLine = { id: 0, who: 'tutor', text: content.opening.text, sentence: content.opening, newlyMet: [] };
  return {
    lines: [opening],
    pendingId: null,
    streamed: '',
    failure: null,
    criteriaMet: content.scenario.successCriteria.map(() => false),
    ended: null,
    nextId: 1,
  };
}

const isLearner = (line: Line): line is LearnerLine => line.who === 'learner';

export function learnerLines(state: ConversationState): LearnerLine[] {
  return state.lines.filter(isLearner);
}

/** The learner line that has no reply (waiting or failed) — always the last line, if any. */
export function openLine(state: ConversationState): LearnerLine | null {
  const last = state.lines[state.lines.length - 1];
  return last && isLearner(last) && last.status !== 'answered' ? last : null;
}

export function conversationReducer(state: ConversationState, action: ConversationAction): ConversationState {
  switch (action.type) {
    case 'send': {
      if (state.ended || state.pendingId !== null || openLine(state)) return state;
      const text = action.text.trim();
      if (!text) return state;
      const line: LearnerLine = { id: state.nextId, who: 'learner', text, via: action.via, hinted: action.hinted, status: 'waiting', ...(action.speech ? { speech: action.speech } : {}) };
      return { ...state, lines: [...state.lines, line], pendingId: line.id, streamed: '', failure: null, nextId: state.nextId + 1 };
    }
    case 'delta':
      return state.pendingId === null ? state : { ...state, streamed: state.streamed + action.text };
    case 'reply': {
      if (state.pendingId === null) return state;
      const { result } = action;
      const steps = state.criteriaMet.length;
      const criteriaMet = Array.from({ length: steps }, (_, i) => result.criteriaMet[i] === true);
      const newlyMet = criteriaMet.flatMap((met, i) => (met && !state.criteriaMet[i] ? [i] : []));
      const lines = state.lines.map((line): Line =>
        line.id === state.pendingId && isLearner(line) ? { ...line, status: 'answered', ...(result.inflow?.recast.trim() ? { recast: result.inflow } : {}) } : line,
      );
      const reply: TutorLine = { id: state.nextId, who: 'tutor', text: result.reply.text, sentence: result.reply, newlyMet };
      const turns = lines.filter(isLearner).length;
      const goal = result.goalMet || (steps > 0 && criteriaMet.every(Boolean));
      return {
        ...state,
        lines: [...lines, reply],
        pendingId: null,
        streamed: '',
        failure: null,
        criteriaMet,
        ended: goal ? 'goal' : turns >= action.maxTurns ? 'budget' : null,
        nextId: state.nextId + 1,
      };
    }
    case 'fail': {
      if (state.pendingId === null) return state;
      const lineId = state.pendingId;
      return {
        ...state,
        lines: state.lines.map((line): Line => (line.id === lineId && isLearner(line) ? { ...line, status: 'failed' } : line)),
        pendingId: null,
        streamed: '',
        failure: { ...action.failure, lineId },
      };
    }
    case 'retry': {
      const open = openLine(state);
      if (!open || open.status !== 'failed' || state.ended) return state;
      return {
        ...state,
        lines: state.lines.map((line): Line => (line.id === open.id ? { ...open, status: 'waiting' } : line)),
        pendingId: open.id,
        streamed: '',
        failure: null,
      };
    }
    case 'withdraw': {
      const open = openLine(state);
      if (!open) return state;
      return { ...state, lines: state.lines.filter((line) => line.id !== open.id), pendingId: null, streamed: '', failure: null };
    }
    case 'end':
      return state.ended ? state : { ...state, pendingId: null, streamed: '', failure: null, ended: action.by };
  }
}

/** Chat history for the tutor: its own lines as `assistant`, the learner's as `user`. */
export function toHistory(lines: readonly Line[]): ChatMessage[] {
  return lines.map((line) => ({ role: line.who === 'tutor' ? ('assistant' as const) : ('user' as const), content: line.text }));
}

/** Everything said before the given learner line (what `taskTurn` wants as `history`). */
export function historyBefore(state: ConversationState, lineId: number): ChatMessage[] {
  const at = state.lines.findIndex((line) => line.id === lineId);
  return toHistory(at < 0 ? state.lines : state.lines.slice(0, at));
}

/* ───────────────────────────── hints ───────────────────────────── */

export interface Hint {
  chunk: Text;
  /** The first word or two — a start, not the answer. */
  starter: string;
}

const graphemes = (text: string): string[] => {
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  return Segmenter ? Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment) : Array.from(text);
};

/** The opening of a phrase: one or two words (a couple of characters where words are not spaced). */
export function starterOf(lang: LangCode, text: string): string {
  const clean = text.trim();
  // Free-standing punctuation ("Bonjour !") is not a word: a one-word phrase must not be given whole.
  const words = clean.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (lang === 'zh' || words.length <= 1) {
    const letters = graphemes(clean.replace(/^[\p{P}\p{S}\s]+/u, ''));
    const take = lang === 'zh' ? Math.min(2, Math.max(1, letters.length - 1)) : Math.min(2, Math.max(1, Math.ceil(letters.length / 3)));
    return `${letters.slice(0, take).join('')}…`;
  }
  // Leading punctuation (¿, ¡, «) stays with the first word.
  const take = words.length <= 3 ? 1 : 2;
  // A no-break space keeps the ellipsis on the same line as the words it follows.
  return `${words.slice(0, take).join(' ')}\u00a0…`;
}

/** Has the learner already said (most of) this phrase? Then it is no use as a hint. */
export function alreadyUsed(normalize: (text: string) => string, chunk: string, said: readonly string[]): boolean {
  const target = normalize(chunk);
  if (!target) return true;
  const words = target.split(/\s+/).filter(Boolean);
  return said.some((line) => {
    const mine = normalize(line);
    if (!mine) return false;
    if (mine.includes(target)) return true;
    if (words.length < 2) return false;
    const have = new Set(mine.split(/\s+/));
    return words.filter((word) => have.has(word)).length / words.length >= 0.7;
  });
}

/** Is this phrase (near enough) a whole line the other person said? Then it was theirs, not the learner's to say. */
export function sameLine(normalize: (text: string) => string, chunk: string, lines: readonly string[]): boolean {
  const target = normalize(chunk);
  if (!target) return false;
  const words = target.split(/\s+/).filter(Boolean);
  return lines.some((line) => {
    const theirs = normalize(line);
    if (theirs === target) return true;
    const have = theirs.split(/\s+/).filter(Boolean);
    if (words.length < 2 || have.length < 2) return false;
    const shared = words.filter((word) => have.includes(word)).length;
    return shared / words.length >= 0.7 && shared / have.length >= 0.7;
  });
}

/**
 * The phrases still worth offering, in the order the scenario lists them (which follows the
 * conversation: greet, ask, pay, leave). Left out: phrases the learner has already used, and
 * phrases that turned out to be the other person's lines (scenario lists hold both sides).
 */
export function availableHints(lang: LangCode, chunks: readonly Text[], said: readonly string[], normalize: (text: string) => string, theirLines: readonly string[] = []): Hint[] {
  return chunks.filter((chunk) => !alreadyUsed(normalize, chunk.text, said) && !sameLine(normalize, chunk.text, theirLines)).map((chunk) => ({ chunk, starter: starterOf(lang, chunk.text) }));
}

/* ───────────────────────────── outcome ───────────────────────────── */

export interface Assistance {
  /** Hint steps opened during the conversation. */
  hints: number;
  /** The useful phrases were opened in the briefing. */
  phrasesOpened: boolean;
  /** "Show meaning" presses on the tutor's lines. */
  meaningsRevealed: number;
}

export function wasAssisted(help: Assistance): boolean {
  return help.hints > 0 || help.phrasesOpened || help.meaningsRevealed > 0;
}

export interface Talk {
  tutorTokens: number;
  learnerTokens: number;
  spokenTokens: number;
  spokenMs: number;
  /** Duration-weighted share of pauses across the spoken turns, when the recogniser reports it. */
  pauseRatio?: number;
  skill: 'speaking' | 'writing';
}

/** Who said how much, and whether the learner mostly spoke or typed. */
export function measureTalk(lines: readonly Line[], count: (text: string) => number): Talk {
  let tutorTokens = 0;
  let learnerTokens = 0;
  let spokenTokens = 0;
  let spokenMs = 0;
  let pausedMs = 0;
  let pauseKnownMs = 0;
  for (const line of lines) {
    const tokens = count(line.text);
    if (line.who === 'tutor') {
      tutorTokens += tokens;
      continue;
    }
    learnerTokens += tokens;
    if (line.via !== 'spoke') continue;
    spokenTokens += tokens;
    const duration = line.speech && Number.isFinite(line.speech.durationMs) ? Math.max(0, line.speech.durationMs) : 0;
    spokenMs += duration;
    if (line.speech && typeof line.speech.pauseRatio === 'number' && duration > 0) {
      pausedMs += duration * Math.min(1, Math.max(0, line.speech.pauseRatio));
      pauseKnownMs += duration;
    }
  }
  const skill = spokenTokens > 0 && spokenTokens * 2 >= learnerTokens ? 'speaking' : 'writing';
  return { tutorTokens, learnerTokens, spokenTokens, spokenMs, skill, ...(pauseKnownMs > 0 ? { pauseRatio: Math.round((pausedMs / pauseKnownMs) * 1000) / 1000 } : {}) };
}

/**
 * What to tell the tutor's debrief about how the learner produced their side. Speaking time is
 * only passed when every turn was spoken: the tutor divides all the learner's words by it, so a
 * conversation that was partly typed would otherwise report a rate nobody spoke at.
 */
export function speechFor(talk: Talk): { spoken: boolean; timing?: { durationMs: number; pauseRatio?: number } } {
  const spoken = talk.skill === 'speaking';
  if (!spoken || talk.spokenTokens !== talk.learnerTokens || talk.spokenMs < 1000) return { spoken };
  return { spoken, timing: { durationMs: talk.spokenMs, ...(talk.pauseRatio !== undefined ? { pauseRatio: talk.pauseRatio } : {}) } };
}

export interface LookedUp {
  itemId: string;
  surface: string;
}

export interface TaskOutcomeInput {
  plan: ActivityPlan;
  state: LearnerState;
  content: TaskContent;
  lines: readonly Line[];
  /** Absent when the learner left before there was anything to look back on. */
  debrief?: TaskDebrief;
  help: Assistance;
  lookedUp: readonly LookedUp[];
  ms: number;
  /** The conversation ran to its end (goal met or turns used up). */
  completed: boolean;
  count: (text: string) => number;
  now?: number;
}

export interface JudgedSteps {
  /** One entry per step; empty when the steps can no longer be told apart (see 'withdrawn'). */
  met: boolean[];
  /**
   * How the look back changed what was ticked along the way:
   *  - 'completed': it found the whole goal done although a step had not been ticked;
   *  - 'withdrawn': every step was ticked, yet it found the goal not reached. Which step fell
   *    short is not known, so none is shown as done or not done.
   */
  revised: 'none' | 'completed' | 'withdrawn';
}

/**
 * Where the goal stands. During the conversation that is what the tutor confirmed turn by turn.
 * Once the conversation has been looked back over, that judgement is final: the tracker, the
 * debrief and the record all say the same thing, and this is the one place it is decided.
 */
export function judgedSteps(criteria: readonly string[], live: readonly boolean[], debrief: Pick<TaskDebrief, 'goalMet'> | undefined): JudgedSteps {
  const met = criteria.map((_, i) => live[i] === true);
  if (!debrief) return { met, revised: 'none' };
  const all = met.length > 0 && met.every(Boolean);
  if (debrief.goalMet) return { met: criteria.map(() => true), revised: all || met.length === 0 ? 'none' : 'completed' };
  return all ? { met: [], revised: 'withdrawn' } : { met, revised: 'none' };
}

/**
 * The events a task leaves behind — all from the engine's `record` helpers.
 *
 * When the learner used a hint, opened the phrases or revealed a translation, the task is
 * recorded as `assisted`: everything is kept (the errors, the graded production, the activity
 * record), but the engine does not read reaching the goal as evidence of ability (PLAN §4: only
 * unassisted first attempts move ability). What counts as evidence is decided there, not here.
 */
export function taskEvents(input: TaskOutcomeInput): NewEvent[] {
  const { plan, state, content, debrief, lines } = input;
  const talk = measureTalk(lines, input.count);
  const finished = record.taskFinished({
    plan,
    state,
    task: { id: content.scenario.id, cefr: content.scenario.cefr },
    // The variation that was actually played: the tutor falls back to the task as written when
    // the planned one is not in the pack, and that is then what is recorded.
    variationId: content.variationId ?? null,
    // The tutor fills in the measures (speaking rate and pauses included, from `speechFor`): they go in as they are.
    ...(debrief ? { debrief: { goalMet: debrief.goalMet, errors: debrief.errors, level: debrief.level, confidence: debrief.confidence }, measures: debrief.measures } : {}),
    skill: talk.skill,
    tutorTokens: talk.tutorTokens,
    learnerTokens: talk.learnerTokens,
    ms: input.ms,
    completed: input.completed,
    assisted: wasAssisted(input.help),
    now: input.now,
  });
  const kept = finished;

  // Words tapped for a gloss enter the learner model (rule 13) and count as "not known yet".
  const seen = new Set<string>();
  const lookups: NewEvent[] = [];
  for (const { itemId } of input.lookedUp) {
    if (seen.has(itemId)) continue;
    seen.add(itemId);
    const at = input.now === undefined ? undefined : input.now + finished.length + lookups.length;
    // These ids come from the lexicon pack, which already describes them: no snapshot needed.
    lookups.push(...record.dictionaryLookup({ state, itemId, now: at }));
  }
  return [...kept, ...lookups];
}
