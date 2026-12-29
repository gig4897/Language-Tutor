/**
 * Vision: read rendered text in the language's script from a small image, with the app's real
 * camera prompt. Skipped when the model has no vision or the host gave no renderer.
 */
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { askObject } from '../ask';
import type { Bank } from '../bank';
import { matchAnswer, normalizeLenient } from '../lenient';
import type { Rng } from '../rng';
import { sample } from '../rng';
import { charSimilarity, clip, countWords } from '../text';
import { lensTextPrompt } from '../tutor-seam';
import type { ExamItem } from '../types';

/** 1 = read exactly (0.9 if only accents or vowel marks differ); 0.5 = at least 90 % of the characters; 0 otherwise. */
export function scoreReading(lang: LangCode, tools: LanguageTools, expected: string, read: string): number {
  if (!read.trim()) return 0;
  const match = matchAnswer(lang, tools, [expected], read);
  if (match.correct) return match.slip ? 0.9 : 1;
  return charSimilarity(normalizeLenient(lang, tools, read), normalizeLenient(lang, tools, expected)) >= 0.9 ? 0.5 : 0;
}

export function visionItems(bank: Bank, count: number, rng: Rng): ExamItem[] {
  const lang = bank.lang;
  // Short signs-and-labels sized text; Arabic without vowel marks, as it appears in the street.
  const pool = bank.clean.filter((c) => {
    const words = countWords(lang, c.text);
    return words >= (lang === 'zh' ? 5 : 3) && words <= (lang === 'zh' ? 14 : 7);
  });
  return sample(pool, count, rng).map((sentence, i) => {
    const shown = lang === 'ar' ? sentence.text.replace(/[\u064B-\u0652\u0670\u0640]/g, '') : sentence.text;
    return {
      id: `vision:${lang}:${i + 1}`,
      section: 'vision' as const,
      calls: 1,
      async run(ctx) {
        if (!ctx.model.capabilities.vision || !ctx.deps.renderText) return { score: 0, skipped: true };
        const image = await ctx.deps.renderText(shown, lang);
        const rom = lang === 'hi' || lang === 'bn' || lang === 'ar';
        const reply = await askObject(ctx, { id: lensTextPrompt.id, messages: lensTextPrompt.build(lang, image, rom), schema: lensTextPrompt.schema(rom), temperature: 0, maxTokens: 600 });
        if (!reply.value) return { score: 0, structured: [reply.obs], detail: { expected: shown, reply: null } };
        const read = (reply.value.lines ?? []).map((l) => String(l.text ?? '')).join(' ');
        return { score: scoreReading(lang, ctx.deps.tools, shown, read), structured: [reply.obs], detail: { expected: shown, read: clip(read, 200) } };
      },
    };
  });
}
