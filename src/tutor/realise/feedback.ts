/**
 * Post-task feedback (rule 7): up to three of the learner's own errors.
 *
 *   'prompt' — the form has been seen before: elicit self-repair with a clue that does NOT
 *              contain the answer (an elicitation, or a metalinguistic clue quoted from the
 *              vetted grammar point), then a retry.
 *   'model'  — the form is new to the learner: show the correct form with a short note,
 *              then a retry.
 *
 * Built without a model: clues come from the grammar pack or a fixed set of elicitations.
 */
import type {
  ActivityPlan,
  FeedbackContent,
  GrammarPoint,
  ItemKind,
  LangCode,
  LearnerContext,
  LearnerError,
  LearnerState,
  ReviewPrompt,
  Sentence,
} from '@/contracts';
import { styleOf } from '../ctx';
import type { Ctx } from '../ctx';
import { TutorError } from '../errors';
import { matchGrammar } from '../grammar';
import { mergeSpan, normKey } from '../text';
import { firstSentences, kindOfId, uniqBy } from '../util';

export const MAX_FEEDBACK_ITEMS = 3;

const ELICIT: Record<LearnerError['category'], string> = {
  vocabulary: 'One word here is not the one you want. Can you say it another way?',
  grammar: 'The idea is clear, but the form of one word is off. Can you fix it?',
  'word-order': 'The words are right; the order is not. Try putting them in a different order.',
  agreement: 'Two words here do not match each other. Which ones, and how would you fix them?',
  spelling: 'Check the spelling of one word.',
  pronunciation: 'One word did not come across clearly. Say it once more, slowly.',
  register:
    'This would be understood, but it is not how you would say it to this person. Try again.',
  other: 'Can you say that another way?',
};

export async function realiseFeedback(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
): Promise<FeedbackContent> {
  const lang = plan.lang;
  const known = new Map([...context.recentErrors, ...state.errors].map((e) => [e.id, e]));
  let errors = (plan.seed.errorIds ?? [])
    .map((id) => known.get(id))
    .filter((e): e is LearnerError => !!e);
  if (!errors.length) {
    // No explicit selection: the newest errors that have not been repaired yet.
    errors = state.errors.filter((e) => e.repaired === 0).sort((a, b) => b.ts - a.ts);
  }
  errors = uniqBy(errors, (e) => e.id).slice(0, MAX_FEEDBACK_ITEMS);
  if (!errors.length) throw new TutorError('missing-content', 'There are no errors to work on.');

  const grammar = await ctx.packs.grammar(lang);
  const items: FeedbackContent['items'] = [];
  for (const error of errors) {
    const point = pointFor(lang, grammar, error);
    const move = seenBefore(state, context, error, point) ? 'prompt' : 'model';
    // The learner's errors come from conversation, so the corrected line carries the conversational variety.
    const sentence = await ctx.annotator.sentence(
      lang,
      error.corrected,
      state,
      styleOf(plan, 'conversation'),
    );
    const said = await ctx.tools.tokenize(lang, error.said);
    const changed = changedTokens(
      lang,
      said.filter((t) => t.isWord).map((t) => t.surface),
      sentence,
    );
    const item: FeedbackContent['items'][number] = {
      error,
      move,
      clue:
        move === 'prompt' ? promptClue(lang, error, point, changed.words) : modelClue(error, point),
      retry: retryPrompt(plan, state, error, point, move, sentence, changed),
    };
    if (point) item.grammar = point;
    items.push(item);
  }
  return { kind: 'feedback', items };
}

/** The vetted grammar point this error belongs to, if any. */
function pointFor(
  lang: LangCode,
  grammar: readonly GrammarPoint[],
  error: LearnerError,
): GrammarPoint | undefined {
  if (error.itemId && kindOfId(error.itemId) === 'gram')
    return grammar.find((g) => g.id === error.itemId);
  if (
    error.category === 'vocabulary' ||
    error.category === 'spelling' ||
    error.category === 'pronunciation'
  )
    return undefined;
  const best = matchGrammar(lang, grammar, error.corrected, { wrong: error.said })[0];
  // Cues alone are weak evidence; require a listed common error or more than one cue.
  return best && best.score >= 2 ? best.point : undefined;
}

/** Has the learner met this form before? Then they can be asked to repair it themselves. */
export function seenBefore(
  state: LearnerState,
  context: LearnerContext,
  error: LearnerError,
  point: GrammarPoint | undefined,
): boolean {
  if (error.repaired > 0) return true;
  if (point && context.grammarSeen.includes(point.id)) return true;
  const item = error.itemId
    ? state.items.get(error.itemId)
    : point
      ? state.items.get(point.id)
      : undefined;
  if (!item) return false;
  // An item that exists only because this very error was logged has not been "seen".
  if (item.source === 'error') return item.recalls > 0 || item.encounters > 1;
  return item.encounters > 0 || item.recalls > 0;
}

interface Changed {
  /** Tokens of the corrected sentence that the learner did not produce. */
  words: string[];
  /** Index range of the single changed span in the corrected sentence, when there is exactly one. */
  span?: [number, number];
}

/** Which tokens of the corrected sentence differ from what was said (longest common subsequence). */
function changedTokens(lang: LangCode, said: string[], corrected: Sentence): Changed {
  const a = said.map((w) => normKey(lang, w));
  const wordIndexes = corrected.tokens.map((t, i) => (t.isWord ? i : -1)).filter((i) => i >= 0);
  const b = wordIndexes.map((i) => normKey(lang, corrected.tokens[i]?.surface ?? ''));
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i] as number[];
      row[j] =
        a[i] === b[j]
          ? ((table[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((table[i + 1] as number[])[j] as number, row[j + 1] as number);
    }
  }
  const kept = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept.add(j);
      i++;
      j++;
    } else if (
      ((table[i + 1] as number[])[j] as number) >= ((table[i] as number[])[j + 1] as number)
    )
      i++;
    else j++;
  }
  const changed = wordIndexes.filter((_, k) => !kept.has(k));
  const words = changed.map((index) => corrected.tokens[index]?.surface ?? '');
  if (!changed.length || changed.length === wordIndexes.length) return { words };
  const first = changed[0] as number;
  const last = changed[changed.length - 1] as number;
  // One contiguous run of changed words (punctuation/space between them allowed) can be a cloze gap.
  const contiguous = wordIndexes
    .filter((index) => index >= first && index <= last)
    .every((index) => changed.includes(index));
  return contiguous ? { words, span: [first, last] } : { words };
}

/** A clue for self-repair. It must never contain the answer (rule 11). */
function promptClue(
  lang: LangCode,
  error: LearnerError,
  point: GrammarPoint | undefined,
  answerWords: string[],
): string {
  const answers = answerWords.map((w) => normKey(lang, w)).filter((w) => w.length > 1);
  const leaks = (text: string) => {
    const key = ` ${normKey(lang, text).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')} `;
    return (
      answers.some((w) => key.includes(` ${w} `)) ||
      normKey(lang, text).includes(normKey(lang, error.corrected))
    );
  };
  const lead = `You said: “${error.said}”.`;
  if (point) {
    const listed = point.commonErrors.find((e) =>
      normKey(lang, error.said).includes(normKey(lang, e.wrong)),
    )?.note;
    const candidates = [listed, point.summary]
      .filter((c): c is string => !!c)
      .map((c) => firstSentences(c, 2));
    const safe = candidates.find((c) => !leaks(c));
    if (safe) return `${lead} ${safe} Try it again.`;
    return `${lead} Think about ${point.title.toLowerCase()}. Try it again.`;
  }
  return `${lead} ${ELICIT[error.category]}`;
}

/** For a form the learner has not met: show it, with a note of at most two sentences. */
function modelClue(error: LearnerError, point: GrammarPoint | undefined): string {
  const note = firstSentences(error.note || point?.summary || '', 2);
  return `A natural way to say this: “${error.corrected}”.${note ? ` ${note}` : ''}`;
}

function retryPrompt(
  plan: ActivityPlan,
  state: LearnerState,
  error: LearnerError,
  point: GrammarPoint | undefined,
  move: 'prompt' | 'model',
  corrected: Sentence,
  changed: Changed,
): ReviewPrompt {
  const itemId = error.itemId ?? point?.id ?? `error:${error.id}`;
  const kind: ItemKind =
    kindOfId(itemId) ??
    (error.category === 'vocabulary' || error.category === 'spelling' ? 'lex' : 'gram');
  const item = {
    itemId,
    kind: state.items.get(itemId)?.kind ?? kind,
    stage: state.items.get(itemId)?.stage ?? ('learning' as const),
  };
  // Retry in the mode the error was made in, when the plan allows it; otherwise follow the plan.
  const canSpeak = plan.skills.length === 0 || plan.skills.includes('speaking');
  const spoken = error.skill
    ? error.skill === 'speaking' && canSpeak
    : plan.skills.includes('speaking') && !plan.skills.includes('writing');

  // After modelling, retrieve just the part that was wrong; after a prompt, say the whole thing again.
  if (move === 'model' && changed.span) {
    const [from, to] = changed.span;
    const sentence: Sentence = { ...corrected, tokens: mergeSpan(corrected.tokens, from, to, {}) };
    const answer = sentence.tokens[from]?.surface ?? '';
    if (answer)
      return {
        itemId,
        prompt: 'cloze',
        skill: 'writing',
        sentence,
        gapTokenIndex: from,
        answers: [answer],
        item,
      };
  }
  return {
    itemId,
    prompt: spoken ? 'speak' : 'produce',
    skill: spoken ? 'speaking' : 'writing',
    sentence: corrected,
    answers: [error.corrected],
    cue: `Say it again, corrected: “${error.said}”`,
    item,
  };
}
