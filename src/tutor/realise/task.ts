/**
 * Output tasks: a role-play with a real-world goal (rule 6). The scenario, its hidden facts
 * and its success criteria come from the task pack; the model only supplies the character's
 * opening line, which is verified like any other text. Tasks need a model.
 */
import type {
  ActivityPlan,
  LearnerContext,
  LearnerState,
  Sentence,
  TaskContent,
} from '@/contracts';
import { ask, buildPitch, capFor, isBadOutput, styleOf } from '../ctx';
import type { Ctx } from '../ctx';
import { isAbort, NEEDS_MODEL_HINT, TutorError } from '../errors';
import { varietyOf, wantsRom } from '../prompts/shared';
import { openingPrompt, taskSystemPrompt } from '../prompts/task';
import type { OpeningOut, TaskBrief } from '../prompts/task';
import { CHARACTER_NAMES } from '../strings';
import { clamp, cleanLine } from '../util';
import { verifyText } from '../verify';
import { playScenario } from './variation';

export async function realiseTask(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
): Promise<TaskContent> {
  const lang = plan.lang;
  const written = (await ctx.packs.tasks(lang)).find((t) => t.id === plan.seed.taskId);
  if (!written)
    throw new TutorError(
      'missing-content',
      `No task scenario ${plan.seed.taskId ?? '(none given)'} in the ${lang} pack.`,
    );
  const model = ctx.model;
  if (!model)
    throw new TutorError(
      'needs-model',
      'A conversation task needs a connected model.',
      NEEDS_MODEL_HINT,
    );

  // The scenario as it is played this time: the variation the engine chose, merged in.
  const { scenario, variationId, twist } = playScenario(written, plan.seed.variationId);

  const brief: TaskBrief = {
    lang,
    variety: varietyOf(lang, 'conversation', scenario.variety),
    scenario,
    twist,
    pitch: await buildPitch(ctx, lang, state, context),
    vowelling: plan.constraints.vowelling,
    rom: wantsRom(lang, plan.constraints.romanization),
  };
  const maxWords = plan.level < 2 ? 8 : plan.level < 3 ? 12 : 16;
  // Words of the place name are names, not vocabulary.
  const names = [
    ...CHARACTER_NAMES[lang],
    ...scenario.setting.place.split(/[\s,]+/).filter((w) => /^\p{Lu}/u.test(w)),
  ];

  let last: OpeningOut | null = null;
  let opening: Sentence | undefined;
  let failure: unknown;
  try {
    const verified = await verifyText(ctx.annotator, {
      lang,
      state,
      min: plan.constraints.coverage[0],
      policy: 'gloss',
      annotate: { names, ...styleOf(plan, 'conversation', scenario.variety) },
      repairUnknown: !brief.pitch.beginner,
      first: async () => {
        last = await ask(model, {
          id: openingPrompt.id,
          messages: openingPrompt.build(brief, maxWords),
          schema: openingPrompt.schema(brief.rom),
          temperature: 0.7,
          maxTokens: capFor(lang, 300),
        });
        return [{ text: cleanLine(last.text), en: last.en, rom: last.rom }];
      },
      repair: async (problem) => {
        last = await ask(model, {
          id: `${openingPrompt.id}-repair`,
          messages: openingPrompt.repair(brief, maxWords, last, problem.unknown),
          schema: openingPrompt.schema(brief.rom),
          temperature: 0.4,
          maxTokens: capFor(lang, 300),
        });
        return [{ text: cleanLine(last.text), en: last.en, rom: last.rom }];
      },
    });
    if (verified.ok) opening = verified.sentences[0];
  } catch (error) {
    if (isAbort(error)) throw error;
    failure = error;
  }

  if (!opening) {
    // A model that cannot be reached cannot run the conversation either: say so now.
    if (failure && !isBadOutput(failure)) throw failure;
    opening = await greetingFromPack(ctx, plan, state, scenario.register);
  }
  if (!opening)
    throw new TutorError(
      'unverifiable',
      'The model could not open this task in language the learner can follow.',
      'Try again, or connect a stronger model.',
    );

  const content: TaskContent = {
    kind: 'task',
    scenario,
    opening,
    systemPrompt: taskSystemPrompt.build(brief),
    maxTurns: clamp(
      Math.round((plan.estMinutes || 4) * 2) + scenario.successCriteria.length,
      4,
      14,
    ),
  };
  if (variationId !== undefined) {
    content.variationId = variationId;
    content.twist = twist;
  }
  const image = await ctx.packs.image(lang, scenario.imageId, scenario.setting.country);
  if (image) content.image = image;
  return content;
}

/** A vetted greeting to open with when the model's own opening could not be used. */
async function greetingFromPack(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  register: string,
): Promise<Sentence | undefined> {
  const chunks = (await ctx.packs.chunks(plan.lang)).filter((c) => /greet/i.test(c.function));
  const formal = register === 'formal';
  const chunk =
    chunks.find((c) =>
      formal
        ? c.register === 'formal' || c.register === 'neutral'
        : c.register === 'neutral' || c.register === 'informal',
    ) ?? chunks[0];
  if (!chunk) return undefined;
  return ctx.annotator.sentence(plan.lang, chunk.text, state, {
    en: chunk.en,
    rom: chunk.rom,
    ...styleOf(plan, 'conversation', chunk.variety),
  });
}
