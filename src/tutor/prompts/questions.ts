/**
 * Comprehension questions over a text that has ALREADY been verified, so they always match
 * what the learner will read.
 *
 * SCHEMA (flat on purpose — three lettered options are easier for small models than arrays):
 *   English questions (below A2):
 *     { "questions": [ { "q": string, "a": string, "b": string, "c": string, "answer": "a"|"b"|"c" } ] }
 *   Target-language questions (from A2) add "q_en", "a_en", "b_en", "c_en".
 *
 * Options are shuffled in code, so the model may always put the right answer first if it likes.
 *
 * ANSWER CHECK — the questions are then answered blind, in their shuffled order:
 *   { "answers": [ "a"|"b"|"c", … ] }      one letter per question
 * A question is kept only if this second pass picks the option the first pass marked right.
 * Answers become ability evidence, so a wrong key is worse than a missing question.
 */
import { z } from 'zod';
import type { ChatMessage, LangCode } from '@/contracts';
import { bullets, JSON_ONLY, languageName, shortName, system, user } from './shared';

export interface QuestionOut {
  q: string;
  a: string;
  b: string;
  c: string;
  answer: string;
  q_en?: string;
  a_en?: string;
  b_en?: string;
  c_en?: string;
}
export interface QuestionsOut {
  questions: QuestionOut[];
}

export function questionsSchema(inTarget: boolean): z.ZodType<QuestionsOut> {
  const en = inTarget
    ? { q_en: z.string(), a_en: z.string(), b_en: z.string(), c_en: z.string() }
    : {};
  const question = z.object({
    q: z.string(),
    a: z.string(),
    b: z.string(),
    c: z.string(),
    ...en,
    answer: z.string(),
  });
  return z.object({ questions: z.array(question) }) as unknown as z.ZodType<QuestionsOut>;
}

export interface QuestionsBrief {
  lang: LangCode;
  variety?: string;
  cefr: string;
  count: number;
  inTarget: boolean;
  lines: Array<{ text: string; en: string }>;
}

export const questionsPrompt = {
  id: 'questions',
  version: 1,
  schema: questionsSchema,

  build(brief: QuestionsBrief): ChatMessage[] {
    const name = shortName(brief.lang);
    const text = brief.lines.map((l, i) => `${i + 1}. ${l.text}  (${l.en})`).join('\n');
    const format = brief.inTarget
      ? `{"questions":[{"q":"<question in ${name}>","q_en":"<question in English>","a":"<option in ${name}>","a_en":"<in English>","b":"…","b_en":"…","c":"…","c_en":"…","answer":"<a|b|c>"}]}`
      : '{"questions":[{"q":"<question in English>","a":"<option>","b":"<option>","c":"<option>","answer":"<a|b|c>"}]}';
    return [
      system(
        'You write comprehension questions for language learners. The questions test whether the text was understood, never vocabulary or grammar.',
      ),
      user(
        `A learner (CEFR ${brief.cefr}) has just read this ${languageName(brief.lang, brief.variety)} text:\n\n${text}\n\n` +
          `Write ${brief.count} multiple-choice question${brief.count === 1 ? '' : 's'} about what the text says.\n` +
          bullets([
            brief.inTarget
              ? `Write the questions and options in ${name}, using only simple words from the text, and give an English translation of each.`
              : 'Write the questions and options in English.',
            'Three options each: exactly one is right according to the text; the other two are plausible but wrong.',
            'Do not ask what a word means. Do not quote the text word for word in the right option.',
            '"answer" is the letter of the right option.',
          ]) +
          `\n\n${JSON_ONLY} Format:\n${format}`,
      ),
    ];
  },
};

export interface AnswersOut {
  answers: string[];
}
export const answersSchema: z.ZodType<AnswersOut> = z.object({ answers: z.array(z.string()) });

export interface AnswerCheckBrief {
  lang: LangCode;
  lines: Array<{ text: string; en: string }>;
  questions: Array<{ q: string; options: string[] }>;
}

export const answerCheckPrompt = {
  id: 'questions-check',
  version: 1,
  schema: answersSchema,

  build(brief: AnswerCheckBrief): ChatMessage[] {
    const text = brief.lines.map((l, i) => `${i + 1}. ${l.text}  (${l.en})`).join('\n');
    const questions = brief.questions
      .map(
        (q, i) => `${i + 1}. ${q.q}\n${q.options.map((o, k) => `   ${'abc'[k]}) ${o}`).join('\n')}`,
      )
      .join('\n');
    // One placeholder per question: small models copy the shape of the example.
    const format = `{"answers":[${brief.questions.map(() => '"<a|b|c>"').join(',')}]}`;
    return [
      system('You answer reading-comprehension questions using only what the text says.'),
      user(
        `TEXT\n${text}\n\nQUESTIONS\n${questions}\n\nFor each question give the letter of the option the text supports. If the text does not settle it, write "?".\n\n${JSON_ONLY} One letter per question, in order. Format:\n${format}`,
      ),
    ];
  },
};
