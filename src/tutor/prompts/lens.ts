/**
 * Camera: read text in the frame, or name the main object.
 *
 * text    SCHEMA { "lines": [ { "text": string, "en": string, "rom"?: string } ] }
 * object  SCHEMA { "name": string, "with_article": string, "en": string, "example": string,
 *                  "example_en": string, "confidence": number, "others": [ { "name": string, "en": string } ] }
 *         (+ "rom" for hi/bn/ar)
 *
 * The model only reads and names. Lemmas, glosses, article/measure word where the lexicon has
 * them, and "do I already know this?" are resolved locally afterwards.
 */
import { z } from 'zod';
import type { ChatMessage, LangCode } from '@/contracts';
import { bullets, JSON_ONLY, languageName, scriptRule, shortName, system } from './shared';

export interface LensTextOut {
  lines: Array<{ text: string; en: string; rom?: string }>;
}
export function lensTextSchema(rom: boolean): z.ZodType<LensTextOut> {
  return z.object({
    lines: z.array(
      z.object({ text: z.string(), ...(rom ? { rom: z.string() } : {}), en: z.string() }),
    ),
  }) as unknown as z.ZodType<LensTextOut>;
}

export interface LensObjectOut {
  name: string;
  with_article: string;
  en: string;
  example: string;
  example_en: string;
  confidence: number;
  others: Array<{ name: string; en: string }>;
  rom?: string;
}
export function lensObjectSchema(rom: boolean): z.ZodType<LensObjectOut> {
  return z.object({
    name: z.string(),
    ...(rom ? { rom: z.string() } : {}),
    with_article: z.string(),
    en: z.string(),
    example: z.string(),
    example_en: z.string(),
    confidence: z.number(),
    others: z.array(z.object({ name: z.string(), en: z.string() })),
  }) as unknown as z.ZodType<LensObjectOut>;
}

function withImage(text: string, imageDataUrl: string): ChatMessage {
  return {
    role: 'user',
    content: [
      { type: 'image', dataUrl: imageDataUrl },
      { type: 'text', text },
    ],
  };
}

const ARTICLE_HINT: Record<LangCode, string> = {
  es: 'the word with its definite article, e.g. "la mesa"',
  fr: 'the word with its article, e.g. "la table"',
  pt: 'the word with its definite article, e.g. "a mesa"',
  zh: 'the word with "one" and its measure word, e.g. "一张桌子"',
  ar: 'the word with the definite article, e.g. "الطاولة"',
  hi: 'the word followed by its gender in brackets, e.g. "मेज़ (f)"',
  bn: 'the word with its classifier, e.g. "টেবিলটা"',
};

export const lensTextPrompt = {
  id: 'lens-text',
  version: 1,
  schema: lensTextSchema,

  build(lang: LangCode, imageDataUrl: string, rom: boolean): ChatMessage[] {
    const name = shortName(lang);
    return [
      system(
        'You read text in photos exactly as it is written. You never guess text you cannot see.',
      ),
      withImage(
        `Read the ${name} text in this photo.\n` +
          bullets([
            `Copy each line of ${name} text exactly as written, top to bottom. At most 12 lines.`,
            'Give the English meaning of each line.',
            `Skip text in other languages. If there is no readable ${name} text, return an empty list.`,
          ]) +
          `\n\n${JSON_ONLY} Format:\n{"lines":[{"text":"<${name} text>",${rom ? '"rom":"<in Latin letters>",' : ''}"en":"<English meaning>"}]}`,
        imageDataUrl,
      ),
    ];
  },
};

export const lensObjectPrompt = {
  id: 'lens-object',
  version: 1,
  schema: lensObjectSchema,

  build(
    lang: LangCode,
    imageDataUrl: string,
    rom: boolean,
    cefr: string,
    variety?: string,
  ): ChatMessage[] {
    const name = shortName(lang);
    return [
      system(
        'You name everyday objects in photos for language learners, using the ordinary word a native speaker would say.',
      ),
      withImage(
        `What is the main object in this photo called in ${languageName(lang, variety)}?\n` +
          bullets([
            '"name": the everyday noun for it — one word or short phrase, no article.',
            `"with_article": ${ARTICLE_HINT[lang]}.`,
            `"example": one short, simple ${name} sentence a CEFR ${cefr} learner could say about it.`,
            '"confidence": 0 to 1 — how sure you are what the object is.',
            '"others": up to 2 other things it might be, or other common words for it. Empty list if none.',
            scriptRule(lang, lang === 'ar' ? 'full' : undefined),
          ]) +
          `\n\n${JSON_ONLY} Format:\n{"name":"…",${rom ? '"rom":"<name in Latin letters>",' : ''}"with_article":"…","en":"<English>","example":"…","example_en":"…","confidence":<0 to 1>,"others":[{"name":"…","en":"…"}]}`,
        imageDataUrl,
      ),
    ];
  },
};
