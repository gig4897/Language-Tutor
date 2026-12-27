/**
 * Carrier sentences for review items that have no example sentence in the packs. Used only
 * for those items, in one batch; every sentence is checked locally (it must contain the word,
 * and everything around it must be known) and silently dropped if it fails.
 *
 * SCHEMA { "items": [ { "n": number, "text": string, "en": string, "rom"?: string } ] }
 */
import { z } from 'zod';
import type { ChatMessage, LangCode } from '@/contracts';
import {
  allowedBlock,
  bullets,
  JSON_ONLY,
  languageName,
  maxSentenceWords,
  scriptRule,
  shortName,
  system,
  user,
  vocabularyRules,
} from './shared';
import type { Pitch } from './shared';

export interface CarriersOut {
  items: Array<{ n: number; text: string; en: string; rom?: string }>;
}
export function carriersSchema(rom: boolean): z.ZodType<CarriersOut> {
  return z.object({
    items: z.array(
      z.object({
        n: z.number(),
        text: z.string(),
        ...(rom ? { rom: z.string() } : {}),
        en: z.string(),
      }),
    ),
  }) as unknown as z.ZodType<CarriersOut>;
}

export interface CarriersBrief {
  lang: LangCode;
  variety?: string;
  pitch: Pitch;
  vowelling?: 'full' | 'partial' | 'none';
  rom: boolean;
  words: Array<{ word: string; en: string }>;
}

export const carriersPrompt = {
  id: 'review-carriers',
  version: 1,
  schema: carriersSchema,

  build(brief: CarriersBrief): ChatMessage[] {
    const name = shortName(brief.lang);
    const list = brief.words.map((w, i) => `${i + 1}. ${w.word} (${w.en})`).join('\n');
    return [
      system('You write short, correct example sentences for language learners.'),
      user(
        `Write one example sentence in ${languageName(brief.lang, brief.variety)} for each numbered word, for a learner at CEFR ${brief.pitch.cefr}.\n\n${list}\n\nRULES\n` +
          bullets([
            `Each sentence uses its word once and makes the meaning clear. At most ${maxSentenceWords(brief.pitch.level)} words.`,
            ...vocabularyRules(brief.pitch, { newWords: true, lang: brief.lang }),
            scriptRule(brief.lang, brief.vowelling),
          ]) +
          `\n${allowedBlock(brief.pitch)}\n${JSON_ONLY} Format:\n{"items":[{"n":<the word's number>,"text":"<${name} sentence>",${brief.rom ? '"rom":"<in Latin letters>",' : ''}"en":"<English meaning>"}]}`,
      ),
    ];
  },
};
