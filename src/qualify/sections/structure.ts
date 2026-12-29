/**
 * Structure: can the model return valid structured output for the app's real schemas, through
 * the harness's own ladder (native JSON schema → JSON mode → plain prompt, one repair each)?
 *
 * Dedicated items exercise the task opening, the goal judge and (full exam) comprehension
 * questions. Every other structured call in the exam — constraint texts, debriefs, camera
 * reads — is tallied into this section as well (see `summarise` in run.ts).
 */
import type { LangCode } from '@/contracts/languages';
import { askObject } from '../ask';
import type { Bank } from '../bank';
import type { Rng } from '../rng';
import { sample } from '../rng';
import { clip, purityOf, scriptProfile } from '../text';
import { judgePrompt, openingPrompt, questionsPrompt } from '../tutor-seam';
import type { JudgeOut, TaskBrief } from '../tutor-seam';
import type { ExamItem } from '../types';
import { CONDUCT_PITCH, SCENES, sceneScenario } from './conduct';

/** The tutor's line that states the price — step 2 of the café task happens here (authored). */
const PRICE_LINE: Record<LangCode, string> = {
  es: 'Claro. Un café con leche son 45 pesos.',
  fr: 'Bien sûr. Un café au lait, c’est 45.',
  pt: 'Claro. Um café com leite custa 45.',
  zh: '好的。一杯咖啡 45 块。',
  hi: 'ज़रूर। एक चाय 30 रुपये की है।',
  bn: 'অবশ্যই। এক কাপ চা 30 টাকা।',
  ar: 'حاضر. القهوة بـ 45 جنيه.',
};
/** A correct version of the learner's order (the judge item is about goal steps, not errors). */
const ORDER_LINE: Record<LangCode, string> = {
  es: 'Hola. Quiero un café con leche, por favor. ¿Cuánto cuesta?',
  fr: 'Bonjour. Je voudrais un café au lait, s’il vous plaît. C’est combien ?',
  pt: 'Olá. Eu quero um café com leite, por favor. Quanto custa?',
  zh: '你好。我要一杯咖啡。多少钱？',
  hi: 'नमस्ते। मुझे एक चाय चाहिए। कितने की है?',
  bn: 'হ্যালো। আমি এক কাপ চা চাই। দাম কত?',
  ar: 'أهلاً. عايز قهوة، من فضلك. بكام؟',
};

export function structureItems(bank: Bank, size: 'quick' | 'full', rng: Rng): ExamItem[] {
  const lang = bank.lang;
  const cafe = SCENES[0] as (typeof SCENES)[number];
  const scenario = sceneScenario(lang, cafe);
  const rom = lang === 'hi' || lang === 'bn' || lang === 'ar';
  const items: ExamItem[] = [];

  items.push({
    id: `structure:${lang}:opening`,
    section: 'structure',
    calls: 1,
    async run(ctx) {
      const brief: TaskBrief = { lang, variety: scenario.variety, scenario, pitch: CONDUCT_PITCH, vowelling: lang === 'ar' ? 'none' : undefined, rom };
      const reply = await askObject(ctx, { id: openingPrompt.id, messages: openingPrompt.build(brief, 12), schema: openingPrompt.schema(rom), temperature: 0.7, maxTokens: 300 });
      if (!reply.value) return { score: 0, structured: [reply.obs], detail: { reply: null } };
      const text = String(reply.value.text ?? '');
      const sensible = scriptProfile(lang, text).share >= 0.8 && scriptProfile(lang, text).target >= 2 && String(reply.value.en ?? '').trim().length > 0;
      return { score: sensible ? 1 : 0.5, structured: [reply.obs], texts: purityOf(lang, text, bank.latinWords), detail: { text: clip(text, 200), en: clip(String(reply.value.en ?? ''), 200) } };
    },
  });

  items.push({
    id: `structure:${lang}:judge`,
    section: 'structure',
    calls: 1,
    async run(ctx) {
      // Steps 1 (orders) and 2 (learns the price) have happened; step 3 (pays) has not.
      const transcript = [
        { who: 'tutor' as const, text: cafe.opening[lang] },
        { who: 'learner' as const, text: ORDER_LINE[lang] },
        { who: 'tutor' as const, text: PRICE_LINE[lang] },
      ];
      const expected = [true, true, false];
      const reply = await askObject<JudgeOut>(ctx, { id: judgePrompt.id, messages: judgePrompt.build(scenario, transcript), schema: judgePrompt.schema, temperature: 0, maxTokens: 400 });
      if (!reply.value) return { score: 0, structured: [reply.obs], detail: { reply: null } };
      const flags = expected.map((_, i) => reply.value?.checks.find((c) => Math.round(c.step) === i + 1)?.done);
      const right = flags.filter((f, i) => f === expected[i]).length / expected.length;
      // Valid shape is the point of this section; getting the steps right is the rest.
      return { score: 0.6 + 0.4 * right, structured: [reply.obs], metrics: { judgeAccuracy: right }, detail: { expected, flags } };
    },
  });

  if (size === 'full') {
    const lines = sample(bank.clean.filter((c) => c.level === 'A1' || c.level === 'A2'), 4, rng);
    if (lines.length >= 3) {
      items.push({
        id: `structure:${lang}:questions`,
        section: 'structure',
        calls: 1,
        async run(ctx) {
          const reply = await askObject(ctx, {
            id: questionsPrompt.id,
            messages: questionsPrompt.build({ lang, variety: lines[0]?.variety, cefr: 'A2', count: 2, inTarget: true, lines: lines.map((l) => ({ text: l.text, en: l.en })) }),
            schema: questionsPrompt.schema(true),
            temperature: 0.4,
            maxTokens: 900,
          });
          if (!reply.value) return { score: 0, structured: [reply.obs], detail: { reply: null } };
          const questions = reply.value.questions ?? [];
          const sensible = questions.length >= 1 && questions.every((q) => /^[abc]$/i.test(String(q.answer ?? '').trim()) && String(q.q ?? '').trim().length > 0);
          return { score: sensible ? 1 : 0.5, structured: [reply.obs], detail: { questions: questions.length } };
        },
      });
    }
  }
  return items;
}
