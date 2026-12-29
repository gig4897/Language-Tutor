/**
 * "Why is it said this way?" — answered ONLY from vetted grammar notes that were retrieved
 * locally by their cues (product rule 11). The model's job is to pick the note that applies
 * and point at the words in the learner's sentence; it may not add rules of its own.
 *
 * SCHEMA { "note": number, "answer": string }
 *   note = the number of the note used, or 0 when none of them answers the question —
 *   in which case the tutor says honestly that it has no vetted note.
 */
import { z } from 'zod';
import type { ChatMessage, GrammarPoint, LangCode } from '@/contracts';
import { bullets, JSON_ONLY, languageName, shortName, system, user } from './shared';

export interface ExplainOut {
  note: number;
  answer: string;
}
export const explainSchema: z.ZodType<ExplainOut> = z.object({
  note: z.number(),
  answer: z.string(),
});

export interface ExplainBrief {
  lang: LangCode;
  cefr: string;
  sentence: string;
  question?: string;
  points: GrammarPoint[];
  /** Language of the answer: English up to B1, then the target language. */
  answerIn: 'en' | 'target';
}

export const explainPrompt = {
  id: 'explain',
  version: 1,
  schema: explainSchema,

  build(brief: ExplainBrief): ChatMessage[] {
    const notes = brief.points
      .map((p, i) => {
        const examples = p.examples
          .slice(0, 2)
          .map((e) => `${e.text} (${e.en})`)
          .join(' · ');
        return `[${i + 1}] ${p.title}\n${p.summary}\n${p.explanation}\nExamples: ${examples}`;
      })
      .join('\n\n');
    return [
      system(
        "You answer a language learner's question using only the reference notes you are given. You never add grammar rules from your own knowledge.",
      ),
      user(
        `A learner (CEFR ${brief.cefr}) is looking at this ${languageName(brief.lang)} sentence:\n"${brief.sentence}"\n` +
          `Their question: ${brief.question?.trim() || 'Why is it said this way?'}\n\nNOTES\n${notes}\n\n` +
          bullets([
            'Answer using ONLY the notes. Point at the exact words in the sentence that the note is about.',
            `Answer in ${brief.answerIn === 'en' ? 'English' : `simple ${shortName(brief.lang)}`}, at most 3 short sentences.`,
            '"note": the number of the note you used. If none of the notes answers the question, set "note" to 0 and leave "answer" empty.',
          ]) +
          `\n\n${JSON_ONLY} Format:\n{"note":<number of the note, or 0>,"answer":"…"}`,
      ),
    ];
  },
};
