/**
 * Retrieval over the vetted grammar pack. Grammar points are matched to a sentence or an
 * error by their surface cues and listed common errors — locally, with no model involved —
 * so that anything the tutor says about grammar can quote a vetted point (rule 11).
 */
import type { GrammarPoint, LangCode, LanguageTools, LearnerError } from '@/contracts';
import { findSpans, normKey, tokenOffsets } from './text';
import { addedIndexes } from './util';

export interface GrammarMatch {
  point: GrammarPoint;
  score: number;
}

const STOP = new Set([
  'what',
  'why',
  'when',
  'where',
  'which',
  'does',
  'this',
  'that',
  'here',
  'there',
  'with',
  'from',
  'have',
  'used',
  'word',
  'mean',
  'means',
  'about',
  'said',
  'instead',
  'should',
  'would',
  'could',
  'the',
  'and',
  'not',
]);

function has(lang: LangCode, text: string, needle: string): boolean {
  return needle.trim().length > 0 && findSpans(lang, text, [needle]).length > 0;
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w));
}

/**
 * Score every grammar point against target-language text. `wrong` is what the learner said
 * (matched against the points' common errors); `question` is an English question whose words
 * are compared with titles. Returns matches with score > 0, best first.
 */
export function matchGrammar(
  lang: LangCode,
  points: readonly GrammarPoint[],
  text: string,
  options: { wrong?: string; question?: string; variety?: string } = {},
): GrammarMatch[] {
  const matches: GrammarMatch[] = [];
  const key = normKey(lang, text);
  const asked = new Set(words(options.question ?? ''));
  for (const point of points) {
    let score = 0;
    for (const cue of point.cues) {
      if (has(lang, text, cue)) score += 1 + 0.5 * (cue.trim().split(/\s+/).length - 1);
    }
    for (const error of point.commonErrors) {
      if (options.wrong && has(lang, options.wrong, error.wrong)) score += 3;
      if (has(lang, text, error.right)) score += 1;
    }
    if (point.examples.some((e) => normKey(lang, e.text) === key)) score += 2;
    // The learner's question only breaks ties between points that the sentence itself supports.
    if (score > 0 && asked.size) {
      const title = words(`${point.title} ${point.summary}`);
      score += 0.5 * title.filter((w) => asked.has(w)).length;
    }
    if (score > 0 && options.variety && point.variety && point.variety !== options.variety)
      score *= 0.5;
    if (score > 0) matches.push({ point, score });
  }
  return matches.sort((a, b) => b.score - a.score);
}

/** Error categories for which a grammar point can be the explanation at all. */
export const GRAMMATICAL: ReadonlySet<LearnerError['category']> = new Set([
  'grammar',
  'agreement',
  'word-order',
]);

/** A word of the corrected sentence that the learner did not say (character range). */
export interface ChangedRange {
  start: number;
  end: number;
}

export async function changedRanges(
  lang: LangCode,
  tools: LanguageTools,
  said: string,
  corrected: string,
): Promise<ChangedRange[]> {
  const key = (surface: string) => normKey(lang, surface);
  const before = (await tools.tokenize(lang, said))
    .filter((t) => t.isWord)
    .map((t) => key(t.surface));
  const tokens = await tools.tokenize(lang, corrected);
  const offsets = tokenOffsets(corrected, tokens);
  const words = tokens.map((t, i) => ({ t, i })).filter(({ t }) => t.isWord);
  const added = addedIndexes(
    before,
    words.map(({ t }) => key(t.surface)),
  );
  return words
    .filter((_, k) => added.includes(k))
    .map(({ t, i }) => ({
      start: offsets[i] as number,
      end: (offsets[i] as number) + t.surface.length,
    }));
}

/**
 * The vetted grammar point that explains a learner's error — or none.
 *
 * A point is attached only when the error is grammatical AND the point is about the words that
 * actually changed: one of its cues covers a corrected word, or one of its listed common
 * errors is exactly this slip. A cue that merely occurs elsewhere in the sentence is not
 * evidence ("Je veux un café" → "Je voudrais un café" is not about the article "un").
 * `only` restricts the search to one point (the item the error was already filed under).
 */
export function pointForError(
  lang: LangCode,
  points: readonly GrammarPoint[],
  error: Pick<LearnerError, 'said' | 'corrected' | 'category'>,
  changed: readonly ChangedRange[],
  only?: string,
): GrammarPoint | undefined {
  if (!GRAMMATICAL.has(error.category)) return undefined;
  const inSpan = (needle: string) =>
    findSpans(lang, error.corrected, [needle]).some((s) =>
      changed.some((c) => s.start < c.end && s.end > c.start),
    );
  let best: GrammarMatch | undefined;
  for (const point of points) {
    if (only && point.id !== only) continue;
    let score = 0;
    for (const listed of point.commonErrors) {
      if (
        has(lang, error.said, listed.wrong) &&
        has(lang, error.corrected, listed.right) &&
        (!changed.length || inSpan(listed.right))
      )
        score += 3;
    }
    for (const cue of point.cues)
      if (inSpan(cue)) score += 1 + 0.5 * (cue.trim().split(/\s+/).length - 1);
    if (score > 0 && (!best || score > best.score)) best = { point, score };
  }
  return best?.point;
}
