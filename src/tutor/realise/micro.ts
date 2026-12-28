/**
 * Beginners' readings (rule 3) and the cap on what a text presents as new.
 *
 * Below about A1 nearly every word of a real text is new to the learner, so the coverage rule
 * cannot do its job. A reading is then a micro-text: at most two short sentences carrying at
 * most five words the learner has never met — the plan's new words and whatever else has to be
 * glossed, counted together.
 *
 * At every level a text presents at most `plan.constraints.maxNewItems` words as new to learn.
 * Words glossed beyond that stay glossed (a tap shows the meaning) but are not flagged or
 * listed as new.
 *
 * With no model, a reading is built from the packs' own example sentences under the same
 * limits: each sentence introduces or recycles a word the learner is working on, and every
 * word they do not know has a gloss.
 */
import type {
  ActivityPlan,
  ComprehensionQuestion,
  LangCode,
  LearnerState,
  Sentence,
  TextToken,
} from '@/contracts';
import { entryVariety, inputSkill, styleOf } from '../ctx';
import type { Ctx } from '../ctx';
import { lexId } from '../packs';
import type { LexIndex } from '../packs';
import { countTokens } from '../text';
import { kindOfId, rng, shuffle } from '../util';

/** Below this level a reading is a micro-text. The engine plans it so; this is the same line. */
export const MICRO_BELOW_LEVEL = 1;
export const MICRO_MAX_SENTENCES = 2;
/** Words never met before that a micro-text may carry, new and glossed together. */
export const MICRO_MAX_FRESH = 5;
/** Sentences in a reading built from the packs, from A1 up. */
const PACK_READING_SENTENCES = 3;
/** A "short sentence": words (characters for Chinese). */
const SHORT_SENTENCE: Record<'words' | 'zh', number> = { words: 9, zh: 16 };

export function isMicro(plan: Pick<ActivityPlan, 'level' | 'kind'>): boolean {
  return plan.level < MICRO_BELOW_LEVEL && (plan.kind === 'story' || plan.kind === 'culture');
}

/** A word type's key: its item when it has one, else the id it would be listed under. */
function typeKey(lang: LangCode, token: TextToken): string {
  return token.itemIds[0] ?? lexId(lang, token.surface, 'other');
}

function tracked(state: LearnerState, token: TextToken): boolean {
  return token.itemIds.some((id) => state.items.has(id));
}

/**
 * Word types the learner has never met: not known and not something they are already working
 * on. This is what "new words" means to a beginner, whatever the tokens are flagged as.
 */
export function freshTypes(
  lang: LangCode,
  state: LearnerState,
  sentences: readonly Sentence[],
): string[] {
  const seen = new Set<string>();
  for (const sentence of sentences) {
    for (const token of sentence.tokens) {
      if (!token.isWord || token.known || tracked(state, token)) continue;
      seen.add(typeKey(lang, token));
    }
  }
  return [...seen];
}

/**
 * Cut a text down to a micro-text: its first two sentences, or only the first, whichever stays
 * within five never-met words. Null when even the first sentence does not.
 */
export function fitMicro(
  lang: LangCode,
  state: LearnerState,
  sentences: readonly Sentence[],
): Sentence[] | null {
  for (let n = Math.min(MICRO_MAX_SENTENCES, sentences.length); n >= 1; n--) {
    const kept = sentences.slice(0, n);
    if (freshTypes(lang, state, kept).length <= MICRO_MAX_FRESH) return kept;
  }
  return null;
}

/**
 * Hold a text to its cap on new words. `first` are the item ids the text was built around (the
 * plan's new items, a note's key terms): they keep their place ahead of words that were only
 * glossed to make the text readable. Tokens beyond the cap lose the "new" flag and keep their
 * gloss. Returns the keys that are still presented as new, in order.
 */
export function capNew(
  lang: LangCode,
  state: LearnerState,
  sentences: readonly Sentence[],
  first: readonly string[],
  cap: number,
): Set<string> {
  const flagged = new Map<string, TextToken[]>();
  for (const sentence of sentences) {
    for (const token of sentence.tokens) {
      if (!token.isWord || !token.isNew) continue;
      const key = token.itemIds.find((id) => first.includes(id)) ?? typeKey(lang, token);
      const group = flagged.get(key);
      if (group) group.push(token);
      else flagged.set(key, [token]);
    }
  }
  const planned = first.filter((id) => flagged.has(id));
  const others = [...flagged.keys()].filter(
    // A word the learner is already working on is not new, however it had to be glossed.
    (key) => !first.includes(key) && !tracked(state, flagged.get(key)![0]!),
  );
  const keep = new Set([...planned, ...others].slice(0, Math.max(0, cap)));
  for (const [key, tokens] of flagged) {
    if (keep.has(key)) continue;
    for (const token of tokens) token.isNew = false;
  }
  return keep;
}

interface Candidate {
  sentence: Sentence;
  /** The planned word this sentence is here for. */
  itemId: string;
  isNewItem: boolean;
  fresh: string[];
  length: number;
}

export interface PackReading {
  sentences: Sentence[];
  /** Planned new items that made it into the text. */
  present: string[];
  /** One token per never-met word that is not one of the plan's new items. */
  glossed: TextToken[];
}

/**
 * A reading from the packs' example sentences: one sentence for each planned word that fits,
 * new words first, shortest and most readable first, within five never-met words in all.
 * Returns null when not one sentence fits.
 */
export async function packReading(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  lex: LexIndex,
): Promise<PackReading | null> {
  const lang = plan.lang;
  const newItemIds = new Set(plan.newItemIds.filter((id) => kindOfId(id) === 'lex'));
  const limit = isMicro(plan) ? MICRO_MAX_SENTENCES : PACK_READING_SENTENCES;
  const short = lang === 'zh' ? SHORT_SENTENCE.zh : SHORT_SENTENCE.words;
  const random = rng(`${plan.id}:reading`);

  const candidatesFor = async (itemId: string, isNewItem: boolean): Promise<Candidate[]> => {
    const entry = lex.byId.get(itemId);
    const out: Candidate[] = [];
    for (const example of entry?.examples ?? []) {
      if (!example.text.trim() || !example.en.trim()) continue;
      const sentence = await ctx.annotator.sentence(lang, example.text, state, {
        en: example.en,
        rom: example.rom,
        newItemIds,
        ...styleOf(plan, 'reading', entryVariety(entry)),
      });
      const words = sentence.tokens.filter((t) => t.isWord);
      const length = countTokens(lang, sentence.text);
      if (words.length === 0 || length > short) continue;
      // The sentence has to show the word it is there for, and explain every word the learner
      // does not know (rule 3): one without a gloss rules the sentence out.
      if (!words.some((t) => t.itemIds.includes(itemId))) continue;
      if (words.some((t) => !t.known && !t.isNew && !t.gloss)) continue;
      out.push({ sentence, itemId, isNewItem, fresh: freshTypes(lang, state, [sentence]), length });
    }
    // Fewest never-met words first, then shortest; ties broken per plan so readings vary.
    return shuffle(out, random).sort(
      (a, b) => a.fresh.length - b.fresh.length || a.length - b.length,
    );
  };

  const chosen: Candidate[] = [];
  const fresh = new Set<string>();
  const texts = new Set<string>();
  const take = (candidates: Candidate[]): boolean => {
    for (const candidate of candidates) {
      if (texts.has(candidate.sentence.text)) continue;
      const added = candidate.fresh.filter((key) => !fresh.has(key));
      if (fresh.size + added.length > MICRO_MAX_FRESH) continue;
      chosen.push(candidate);
      texts.add(candidate.sentence.text);
      for (const key of added) fresh.add(key);
      return true;
    }
    return false;
  };

  for (const itemId of newItemIds) {
    if (chosen.length >= limit) break;
    // A word already shown by an earlier sentence needs no sentence of its own.
    if (chosen.some((c) => c.sentence.tokens.some((t) => t.itemIds.includes(itemId)))) continue;
    take(await candidatesFor(itemId, true));
  }
  for (const itemId of plan.reviewItemIds) {
    if (chosen.length >= limit) break;
    if (kindOfId(itemId) !== 'lex' || newItemIds.has(itemId)) continue;
    take(await candidatesFor(itemId, false));
  }
  if (chosen.length === 0) return null;

  const sentences = chosen.map((c) => c.sentence);
  const seen = new Set(sentences.flatMap((s) => s.tokens.flatMap((t) => t.itemIds)));
  const present = [...newItemIds].filter((id) => seen.has(id));
  // Never-met words that are not the plan's own: glossed, and flagged new while there is room.
  const glossed: TextToken[] = [];
  const done = new Set<string>();
  for (const sentence of sentences) {
    for (const token of sentence.tokens) {
      if (!token.isWord || token.known || token.isNew || tracked(state, token)) continue;
      const key = typeKey(lang, token);
      for (const other of sentences.flatMap((s) => s.tokens))
        if (other.isWord && !other.known && typeKey(lang, other) === key) other.isNew = true;
      if (!done.has(key)) glossed.push(token);
      done.add(key);
    }
  }
  return { sentences, present, glossed };
}

/**
 * "What does this sentence say?" for a reading too short to supply its own wrong answers: the
 * other choices are the meanings of other example sentences from the packs.
 */
export function packMeaningQuestion(
  plan: ActivityPlan,
  lex: LexIndex,
  sentences: readonly Sentence[],
  b: number,
): ComprehensionQuestion[] {
  const target = sentences.find((s) => s.en.trim().length > 0);
  if (!target) return [];
  const random = rng(`${plan.id}:mq`);
  const taken = new Set(sentences.map((s) => s.en.trim().toLowerCase()));
  const words = (text: string) => text.trim().split(/\s+/).length;
  const size = words(target.en);
  const pool: string[] = [];
  for (const entry of shuffle([...lex.byId.values()], random)) {
    for (const example of entry.examples ?? []) {
      const en = example.en.trim();
      if (!en || taken.has(en.toLowerCase())) continue;
      // Wrong answers of about the same length, so that length gives nothing away.
      if (Math.abs(words(en) - size) > 3) continue;
      taken.add(en.toLowerCase());
      pool.push(en);
      break;
    }
    if (pool.length >= 2) break;
  }
  if (pool.length < 2) return [];
  const options = shuffle([target.en.trim(), ...pool], random);
  return [
    {
      question: {
        text: target.text,
        rom: target.rom,
        en: `What does this sentence say? “${target.text}”`,
      },
      options: options.map((en) => ({ text: en, en })),
      answerIndex: options.indexOf(target.en.trim()),
      skill: inputSkill(plan, 0),
      b,
    },
  ];
}
