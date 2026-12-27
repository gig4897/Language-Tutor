/**
 * Sentences straight from the packs (lexicon examples, grammar examples, chunks), filtered to
 * what this learner can read. This is what input and fluency activities fall back on when no
 * model is connected or a model call fails.
 */
import { cefrToB } from '@/contracts';
import type {
  ActivityPlan,
  ComprehensionQuestion,
  LearnerContext,
  LearnerState,
  Sentence,
} from '@/contracts';
import { entryVariety, inputSkill, styleOf } from '../ctx';
import type { Ctx } from '../ctx';
import { countTokens } from '../text';
import { kindOfId, rng, shuffle, uniqBy } from '../util';

interface Candidate {
  text: string;
  en: string;
  rom?: string;
  variety?: string;
  /** Lower sorts first: sentences carrying the plan's own items are preferred. */
  priority: number;
}

const MAX_CANDIDATES = 160;

export async function packSentences(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
  options: { min: number; maxTokens: number; maxSentences: number },
): Promise<Sentence[]> {
  const lang = plan.lang;
  const random = rng(`${plan.id}:pack`);
  const lex = await ctx.packs.lexicon(lang);
  const wanted = new Set([...plan.reviewItemIds, ...plan.newItemIds]);
  const candidates: Candidate[] = [];

  for (const id of wanted) {
    if (kindOfId(id) !== 'lex') continue;
    const entry = lex.byId.get(id);
    for (const ex of entry?.examples ?? [])
      candidates.push({
        text: ex.text,
        en: ex.en,
        rom: ex.rom,
        variety: entryVariety(entry),
        priority: 0,
      });
  }
  const chunks = await ctx.packs.chunks(lang);
  for (const chunk of chunks) {
    if (wanted.has(chunk.id))
      candidates.push({
        text: chunk.text,
        en: chunk.en,
        rom: chunk.rom,
        variety: chunk.variety,
        priority: 0,
      });
  }

  const grammar = await ctx.packs.grammar(lang);
  const grammarIds = new Set([...context.grammarSeen, ...(plan.seed.grammarIds ?? [])]);
  for (const point of grammar) {
    if (!grammarIds.has(point.id)) continue;
    for (const ex of point.examples)
      candidates.push({
        text: ex.text,
        en: ex.en,
        rom: ex.rom,
        variety: ex.variety ?? point.variety,
        priority: 1,
      });
  }

  const known = shuffle(await ctx.annotator.knownEntries(lang, state), random);
  for (const entry of known) {
    if (candidates.length >= MAX_CANDIDATES) break;
    for (const ex of entry.examples ?? [])
      candidates.push({
        text: ex.text,
        en: ex.en,
        rom: ex.rom,
        variety: entryVariety(entry),
        priority: 2,
      });
  }
  for (const chunk of shuffle(chunks, random)) {
    if (candidates.length >= MAX_CANDIDATES + 20) break;
    if (cefrToB(chunk.cefr) <= plan.level + 0.5 && chunk.register !== 'vulgar')
      candidates.push({
        text: chunk.text,
        en: chunk.en,
        rom: chunk.rom,
        variety: chunk.variety,
        priority: 3,
      });
  }

  const pool = uniqBy(candidates, (c) => c.text.trim())
    .filter((c) => c.text.trim() && c.en.trim())
    .sort((a, b) => a.priority - b.priority)
    .slice(0, MAX_CANDIDATES);

  // Only stories may carry new items; fluency material must be fully known.
  const newItemIds = new Set(plan.kind === 'story' ? plan.newItemIds : []);
  const out: Sentence[] = [];
  let tokens = 0;
  for (const candidate of pool) {
    if (out.length >= options.maxSentences || tokens >= options.maxTokens) break;
    const sentence = await ctx.annotator.sentence(lang, candidate.text, state, {
      en: candidate.en,
      rom: candidate.rom,
      newItemIds,
      ...styleOf(plan, 'reading', candidate.variety),
    });
    if (!sentence.tokens.some((t) => t.isWord)) continue;
    if (ctx.annotator.coverage([sentence]) + 1e-9 < options.min) continue;
    out.push(sentence);
    tokens += countTokens(lang, sentence.text);
  }
  return out;
}

/**
 * Meaning questions that need no model: "what does this sentence say?" with the English of
 * other sentences as distractors. Options are whole meanings, never word matches.
 */
export function meaningQuestions(
  plan: ActivityPlan,
  sentences: readonly Sentence[],
  count: number,
  b: number,
): ComprehensionQuestion[] {
  const usable = uniqBy(
    sentences.filter((s) => s.en.trim().length > 0),
    (s) => s.en.trim().toLowerCase(),
  );
  if (usable.length < 3) return [];
  const random = rng(`${plan.id}:mq`);
  const targets = shuffle(usable, random).slice(0, Math.min(count, usable.length));
  return targets.map((target, index) => {
    const distractors = shuffle(
      usable.filter((s) => s !== target),
      random,
    ).slice(0, 2);
    const options = shuffle([target, ...distractors], random);
    return {
      question: {
        text: target.text,
        rom: target.rom,
        en: `What does this sentence say? “${target.text}”`,
      },
      options: options.map((s) => ({ text: s.en, en: s.en })),
      answerIndex: options.indexOf(target),
      skill: inputSkill(plan, index),
      b,
    };
  });
}
