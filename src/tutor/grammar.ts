/**
 * Retrieval over the vetted grammar pack. Grammar points are matched to a sentence or an
 * error by their surface cues and listed common errors — locally, with no model involved —
 * so that anything the tutor says about grammar can quote a vetted point (rule 11).
 */
import type { GrammarPoint, LangCode } from '@/contracts';
import { findSpans, normKey } from './text';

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
