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

/** What a correction took out and put in, as bags of normalised words (characters for Chinese). */
interface WordChange {
  removed: string[];
  added: string[];
}

function wordsOf(lang: LangCode, text: string): string[] {
  // Authors annotate listed errors in brackets ("Je veux un café. (to a waiter)"): not part of the sentence.
  const plain = text.replace(/\([^)]*\)/g, ' ');
  const raw =
    lang === 'zh'
      ? (plain.match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? [])
      : (plain.match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*['’]?/gu) ?? []);
  return raw.map((word) => normKey(lang, word)).filter(Boolean);
}

function wordChange(lang: LangCode, wrong: string, right: string): WordChange {
  const count = (list: string[]) => {
    const bag = new Map<string, number>();
    for (const word of list) bag.set(word, (bag.get(word) ?? 0) + 1);
    return bag;
  };
  const before = count(wordsOf(lang, wrong));
  const after = count(wordsOf(lang, right));
  const minus = (a: Map<string, number>, b: Map<string, number>) => {
    const out: string[] = [];
    for (const [word, n] of a) for (let i = b.get(word) ?? 0; i < n; i++) out.push(word);
    return out.sort();
  };
  return { removed: minus(before, after), added: minus(after, before) };
}

function sameChange(a: WordChange, b: WordChange): boolean {
  if (a.removed.length + a.added.length === 0) return false; // word order only: nothing to compare
  return a.removed.join('\u0001') === b.removed.join('\u0001') && a.added.join('\u0001') === b.added.join('\u0001');
}

export interface ErrorExplanation {
  point: GrammarPoint;
  /** The note of the listed common error that this slip is, when there is one. */
  note?: string;
}

/**
 * The vetted grammar point that explains a learner's error — or none.
 *
 * A point is attached only when BOTH hold:
 *  - the error is the kind of slip the point is about: it is grammatical, and either it is one
 *    of the point's listed common errors — literally, or the same change (the same words taken
 *    out and put in: "Je peux à venir" → "Je peux venir" is "Je dois à partir" → "Je dois
 *    partir") — or the learner picked the wrong one of the point's own forms ("un table" →
 *    "une table": both are its cues);
 *  - the point's cues are where the correction is: a cue covers a corrected word (or, when the
 *    correction only removed or moved words, a cue is in the corrected sentence).
 *
 * A cue on its own is not enough. "Je vouloir un café" → "Je veux un café" touches a cue of
 * "vouloir, pouvoir, devoir + infinitive", but the slip is a conjugation, and that point's
 * note about infinitives would be beside it. Then there is no note rather than a wrong one.
 * `only` restricts the search to one point (the item the error was already filed under).
 */
export function explainError(
  lang: LangCode,
  points: readonly GrammarPoint[],
  error: Pick<LearnerError, 'said' | 'corrected' | 'category'>,
  changed: readonly ChangedRange[],
  only?: string,
): ErrorExplanation | undefined {
  if (!GRAMMATICAL.has(error.category)) return undefined;
  const inSpan = (needle: string) =>
    findSpans(lang, error.corrected, [needle]).some((s) =>
      changed.some((c) => s.start < c.end && s.end > c.start),
    );
  const slip = wordChange(lang, error.said, error.corrected);
  let best: (ErrorExplanation & { score: number }) | undefined;
  for (const point of points) {
    if (only && point.id !== only) continue;
    let fit = 0;
    let note: string | undefined;
    for (const listed of point.commonErrors) {
      const literal =
        has(lang, error.said, plainOf(listed.wrong)) &&
        has(lang, error.corrected, plainOf(listed.right)) &&
        (!changed.length || inSpan(plainOf(listed.right)));
      const strength = literal
        ? 3
        : sameChange(wordChange(lang, listed.wrong, listed.right), slip)
          ? 2
          : 0;
      if (strength > fit) {
        fit = strength;
        note = listed.note;
      }
    }
    // The wrong member of the point's own set of forms: one cue said where another was needed.
    if (fit === 0) {
      const forms = new Set(point.cues.map((cue) => normKey(lang, cue)).filter(Boolean));
      if (slip.removed.some((w) => forms.has(w)) && slip.added.some((w) => forms.has(w))) fit = 1;
    }
    if (fit === 0) continue; // not a slip this point is about
    let cues = 0;
    for (const cue of point.cues) {
      if (changed.length ? inSpan(cue) : has(lang, error.corrected, cue))
        cues += 1 + 0.5 * (cue.trim().split(/\s+/).length - 1);
    }
    // The listed slip itself, word for word, needs no cue to vouch for it.
    if (cues === 0 && fit < 3) continue;
    const score = fit + cues;
    if (!best || score > best.score) best = { point, note, score };
  }
  return best ? { point: best.point, ...(best.note ? { note: best.note } : {}) } : undefined;
}

function plainOf(text: string): string {
  return text.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

export function pointForError(
  lang: LangCode,
  points: readonly GrammarPoint[],
  error: Pick<LearnerError, 'said' | 'corrected' | 'category'>,
  changed: readonly ChangedRange[],
  only?: string,
): GrammarPoint | undefined {
  return explainError(lang, points, error, changed, only)?.point;
}
