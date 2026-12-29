/**
 * After a task: find errors, find something that went well, and grade the production twice.
 *
 * analysis  SCHEMA { "errors": [ { "said": string, "corrected": string, "category": string, "note": string } ],
 *                    "went_well": string, "quote": string }
 * grade A   SCHEMA { "range": string, "accuracy": string, "interaction": string }   — analytic, levels ascending
 * grade B   SCHEMA { "level": string, "end": string }                               — holistic, levels descending
 * grade T   SCHEMA { "range": string, "accuracy": string, "coherence": string, "errors": number }
 *           — the analytic pass for ONE piece of free production (gradeProduction); it also
 *             counts language errors, the only source of errors-per-100 outside a task debrief.
 *
 * The two grading passes use different framings and never see each other, so their agreement
 * says something. Labels are free strings parsed leniently in code ("A2", "a2+", "below A1").
 * The format examples use placeholders, never real values: small models copy a concrete example
 * verbatim (gemma3:4b returned the sample grade as its grade until the sample was removed).
 * `said` and `quote` must be the learner's exact words — the tutor checks they really occur in
 * the transcript and discards anything that does not.
 */
import { z } from 'zod';
import type { ChatMessage, LangCode } from '@/contracts';
import { bullets, JSON_ONLY, languageName, shortName, system, user } from './shared';

export const ERROR_CATEGORIES = [
  'vocabulary',
  'grammar',
  'word-order',
  'agreement',
  'spelling',
  'register',
  'other',
] as const;

export interface AnalysisOut {
  errors: Array<{ said: string; corrected: string; category: string; note: string }>;
  went_well: string;
  quote: string;
}
export const analysisSchema: z.ZodType<AnalysisOut> = z.object({
  errors: z.array(
    z.object({ said: z.string(), corrected: z.string(), category: z.string(), note: z.string() }),
  ),
  went_well: z.string(),
  quote: z.string(),
});

export interface DebriefBrief {
  lang: LangCode;
  variety?: string;
  cefr: string;
  goal: string;
  /** Whole conversation, oldest first. */
  transcript: Array<{ who: 'tutor' | 'learner'; text: string }>;
  spoken: boolean;
  /** True when this is one piece of free production (a checkpoint answer, a retell), not a conversation. */
  monologue?: boolean;
}

function conversation(brief: DebriefBrief): string {
  return brief.transcript
    .map((t) => `${t.who === 'tutor' ? 'TUTOR' : 'LEARNER'}: ${t.text.replace(/\s+/g, ' ').trim()}`)
    .join('\n');
}

export const analysisPrompt = {
  id: 'debrief-analysis',
  version: 1,
  schema: analysisSchema,

  build(brief: DebriefBrief): ChatMessage[] {
    const name = shortName(brief.lang);
    return [
      system(
        `You are a careful ${name} teacher reviewing a learner's side of a conversation. You are accurate and specific, and you never invent errors.`,
      ),
      user(
        `A learner of ${languageName(brief.lang, brief.variety)} (CEFR ${brief.cefr}) did this role-play. Their goal: ${brief.goal}\n\n${conversation(brief)}\n\n` +
          `Look only at the LEARNER lines.\n` +
          bullets([
            'errors: up to 5 real language errors, the ones that most get in the way of being understood first. If there are none, use an empty list.',
            '"said": the wrong words, copied exactly from the learner. "corrected": those same words, corrected.',
            `"category": one of ${ERROR_CATEGORIES.join(', ')}.`,
            '"note": one short sentence in English saying what to change. No grammar lecture.',
            `Ignore capital letters and punctuation${brief.spoken ? ', and anything that looks like a speech-recognition slip' : ''}. Do not "correct" things that are already acceptable.`,
            '"went_well": ONE English sentence, addressed to the learner as "you", naming something specific they did well. No general praise. "quote": the learner\'s exact words that show it.',
          ]) +
          `\n\n${JSON_ONLY} Format:\n{"errors":[{"said":"…","corrected":"…","category":"<category>","note":"…"}],"went_well":"…","quote":"…"}`,
      ),
    ];
  },
};

/** CEFR anchors, condensed from the Council of Europe's spoken/written interaction scales. */
export const RUBRIC: Array<{ label: string; text: string }> = [
  {
    label: 'below A1',
    text: 'isolated words or fragments; mostly cannot be understood without guessing',
  },
  {
    label: 'A1',
    text: 'memorised phrases and very short, simple sentences about immediate needs; frequent basic errors; relies on the other person',
  },
  {
    label: 'A2',
    text: 'short simple sentences on everyday matters, linked with "and", "but", "because"; basic errors are common but the message is usually clear',
  },
  {
    label: 'B1',
    text: 'connected sentences; can explain, describe and give reasons on familiar topics; errors occur but rarely block meaning',
  },
  {
    label: 'B2',
    text: 'clear, detailed and fairly fluent; good range and control; errors are occasional and often self-corrected',
  },
  {
    label: 'C1',
    text: 'fluent, flexible and precise, with a wide range of language; errors are rare and hard to spot',
  },
  {
    label: 'C2',
    text: 'effortless and natural, with fine shades of meaning; practically no errors',
  },
];

export interface GradeAOut {
  range: string;
  accuracy: string;
  interaction: string;
}
export const gradeASchema: z.ZodType<GradeAOut> = z.object({
  range: z.string(),
  accuracy: z.string(),
  interaction: z.string(),
});

export interface GradeBOut {
  level: string;
  end: string;
}
export const gradeBSchema: z.ZodType<GradeBOut> = z.object({ level: z.string(), end: z.string() });

const GRADER =
  'You are a trained CEFR examiner. You rate only what the learner actually produced, strictly against the level descriptions. Rate what the lines SHOW, not what the learner might be capable of: a few short phrases can show A1 or A2 at most, even when they are correct.';

export const gradeAPrompt = {
  id: 'debrief-grade-analytic',
  version: 1,
  schema: gradeASchema,

  build(brief: DebriefBrief): ChatMessage[] {
    const levels = RUBRIC.map((r) => `${r.label}: ${r.text}`).join('\n');
    return [
      system(GRADER),
      user(
        `Rate the LEARNER's ${shortName(brief.lang)} in this conversation.\n\n${conversation(brief)}\n\nLEVELS\n${levels}\n\n` +
          `Give one level for each of:\n` +
          bullets([
            'range — how wide the vocabulary and sentence patterns are',
            'accuracy — how correct the language is',
            'interaction — how well they kept the exchange going and got things done',
          ]) +
          `\n\n${JSON_ONLY} Use only these labels: ${RUBRIC.map((r) => r.label).join(', ')}. Format:\n{"range":"<level>","accuracy":"<level>","interaction":"<level>"}`,
      ),
    ];
  },
};

export const gradeBPrompt = {
  id: 'debrief-grade-holistic',
  version: 1,
  schema: gradeBSchema,

  build(brief: DebriefBrief): ChatMessage[] {
    const levels = RUBRIC.slice()
      .reverse()
      .map((r) => `${r.label} — ${r.text}`)
      .join('\n');
    const learnerOnly = brief.transcript
      .filter((t) => t.who === 'learner')
      .map((t, i) => `${i + 1}. ${t.text.replace(/\s+/g, ' ').trim()}`)
      .join('\n');
    return [
      system(GRADER),
      user(
        `Here is everything a learner ${brief.spoken ? 'said' : 'wrote'} in ${shortName(brief.lang)} ${brief.monologue ? `when asked: "${brief.goal}"` : `during a role-play (goal: ${brief.goal})`}:\n\n${learnerOnly}\n\n` +
          `Which ONE description fits this production best?\n${levels}\n\n` +
          `Then say whether it sits at the low, middle or high end of that level.\n\n${JSON_ONLY} Format:\n{"level":"<level>","end":"<low|middle|high>"}`,
      ),
    ];
  },
};

export interface GradeTextOut {
  range: string;
  accuracy: string;
  coherence: string;
  errors: number;
}
export const gradeTextSchema: z.ZodType<GradeTextOut> = z.object({
  range: z.string(),
  accuracy: z.string(),
  coherence: z.string(),
  errors: z.number(),
});

export const gradeTextPrompt = {
  id: 'grade-text-analytic',
  version: 1,
  schema: gradeTextSchema,

  build(brief: DebriefBrief): ChatMessage[] {
    const levels = RUBRIC.map((r) => `${r.label}: ${r.text}`).join('\n');
    const text = brief.transcript
      .filter((t) => t.who === 'learner')
      .map((t) => t.text.trim())
      .join('\n');
    return [
      system(GRADER),
      user(
        `A learner was asked: "${brief.goal}"\nThis is what they ${brief.spoken ? 'said' : 'wrote'} in ${shortName(brief.lang)}:\n\n${text}\n\nLEVELS\n${levels}\n\n` +
          `Give one level for each of:\n` +
          bullets([
            'range — how wide the vocabulary and sentence patterns are',
            'accuracy — how correct the language is',
            'coherence — how well the ideas hang together and answer what was asked',
          ]) +
          `\nAlso count the language errors${brief.spoken ? ' (ignore anything that looks like a speech-recognition slip)' : ''}: "errors" is that number.` +
          `\n\n${JSON_ONLY} Use only these labels: ${RUBRIC.map((r) => r.label).join(', ')}. Format:\n{"range":"<level>","accuracy":"<level>","coherence":"<level>","errors":<number>}`,
      ),
    ];
  },
};
