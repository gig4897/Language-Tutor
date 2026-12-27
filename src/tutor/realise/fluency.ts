/**
 * Fluency strand: shadowing and timed retelling (rule 8). No new language ever appears here,
 * so neither activity calls the model — both reuse material the learner has already worked
 * through (this session's earlier activity when the engine names one), else fully known
 * sentences from the packs.
 */
import type {
  ActivityContent,
  ActivityPlan,
  FluencyContent,
  LearnerContext,
  LearnerState,
  Sentence,
  Text,
} from '@/contracts';
import { styleOf } from '../ctx';
import type { Ctx } from '../ctx';
import { TutorError } from '../errors';
import { instruction } from '../strings';
import { countTokens } from '../text';
import { clamp } from '../util';
import { packSentences } from './pack-sentences';

const FLUENCY_MIN_COVERAGE = 0.99;

export async function realiseFluency(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
): Promise<FluencyContent> {
  const lang = plan.lang;
  const kind = plan.kind as 'retell' | 'shadow';
  const previous = plan.seed.previousActivityId
    ? ctx.realised.get(plan.seed.previousActivityId)
    : undefined;
  const min = Math.max(plan.constraints.coverage[0], kind === 'shadow' ? FLUENCY_MIN_COVERAGE : 0);
  const budget = Math.max(12, plan.constraints.lengthTokens);

  let sentences = previous ? sentencesOf(previous) : [];
  let repeatGoal: string | undefined;
  if (previous?.kind === 'task') {
    // Repeating a task: its goal, with the opening line and the scenario's useful phrases as support.
    repeatGoal = previous.scenario.goal;
    for (const chunk of previous.scenario.usefulChunks)
      sentences.push(
        await ctx.annotator.sentence(lang, chunk.text, state, {
          en: chunk.en,
          rom: chunk.rom,
          ...styleOf(plan, 'conversation', chunk.variety ?? previous.scenario.variety),
        }),
      );
  }

  if (kind === 'shadow') {
    // Shadowing needs every word known: keep only the earlier sentences that now qualify.
    sentences = sentences.filter((s) => s.tokens.every((t) => !t.isWord || t.known));
    sentences = trim(lang, sentences, budget);
    if (sentences.length < 2)
      sentences = await packSentences(ctx, plan, state, context, {
        min,
        maxTokens: budget,
        maxSentences: 8,
      });
  } else if (!sentences.length) {
    sentences = await packSentences(ctx, plan, state, context, {
      min: Math.max(min, FLUENCY_MIN_COVERAGE),
      maxTokens: budget,
      maxSentences: 6,
    });
  }
  if (!sentences.length) {
    throw new TutorError(
      'missing-content',
      'There is no fully known material to practise fluency on yet.',
      'Read or review a little more first — fluency practice only uses language you already know.',
    );
  }

  const tokens = sentences.reduce((n, s) => n + countTokens(lang, s.text), 0);
  const perToken = lang === 'zh' ? 0.45 : 0.6;
  let rounds: number[];
  let prompt: Text;
  if (kind === 'shadow') {
    const once = Math.round(tokens * perToken + sentences.length * 2);
    rounds = [once, Math.max(5, Math.round(once * 0.85))];
    prompt = instruction('shadow', lang);
  } else {
    // 4/3/2-style: the same content three times, each round shorter.
    const first = clamp(Math.round((tokens * perToken * 2.5) / 5) * 5, 30, 180);
    rounds = [first, Math.round((first * 0.75) / 5) * 5, Math.round((first * 0.5) / 5) * 5];
    prompt = instruction(repeatGoal ? 'repeatTask' : 'retell', lang);
    if (repeatGoal) prompt = { ...prompt, en: `${prompt.en} Goal: ${repeatGoal}` };
  }
  const rom = await ctx.annotator.romanize(lang, prompt.text);
  if (rom) prompt = { ...prompt, rom };
  return { kind, sentences, rounds, prompt };
}

/** The target-language sentences of an earlier activity, if it has any worth reusing. */
function sentencesOf(content: ActivityContent): Sentence[] {
  switch (content.kind) {
    case 'story':
    case 'culture':
    case 'speedread':
    case 'retell':
    case 'shadow':
      return content.sentences.slice();
    case 'task':
      return [content.opening];
    case 'feedback':
      return content.items.map((i) => i.retry.sentence);
    case 'review':
      return content.prompts
        .map((p) => p.sentence)
        .filter((s) => s.tokens.filter((t) => t.isWord).length > 1);
    default:
      return [];
  }
}

function trim(lang: ActivityPlan['lang'], sentences: Sentence[], budget: number): Sentence[] {
  const out: Sentence[] = [];
  let total = 0;
  for (const s of sentences) {
    const n = countTokens(lang, s.text);
    if (out.length && total + n > budget * 1.25) break;
    out.push(s);
    total += n;
  }
  return out;
}
