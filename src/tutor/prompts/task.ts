/**
 * Live task conversations.
 *
 * Four prompts:
 *   opening  — the tutor character's first line.        SCHEMA { "text": string, "en": string, "rom"?: string }
 *   system   — the standing rules of the role-play (TaskContent.systemPrompt, opaque to the UI).
 *   turn     — one user message holding the transcript and asking for the next line.
 *   judge    — goal check with evidence; used when the reply's state block is missing, to confirm
 *              the finish line, and by the debrief.
 *              SCHEMA { "checks": [ { "step": number, "evidence": string, "done": boolean } ], "understood": boolean }
 *              `evidence` comes before `done` so the model has to find a line before it decides;
 *              the tutor then checks that the quoted line really is in the conversation.
 *
 * TURN PROTOCOL (plain text, streamed — survives models that cannot do JSON):
 *
 *   <the character's line, in the target language>
 *   ###
 *   en: <English translation of the line>
 *   done: <numbers of goal steps completed so far, or "none">
 *   understood: <yes|no>
 *   meant: <only when understood is no: the learner's last message in correct target language>
 *
 * Everything before "###" is the reply and is streamed to the learner; everything after is
 * state and never shown. Every field is optional to the parser (small models often drop the
 * "###" line itself); if `done` is missing the tutor makes one small `judge` call instead.
 *
 * The transcript goes in a single user message (not as chat turns) so the format instruction is
 * always the last thing the model reads, and so the prompt works with any chat template.
 */
import { z } from 'zod';
import type { ChatMessage, LangCode, TaskScenario } from '@/contracts';
import {
  allowedBlock,
  bullets,
  JSON_ONLY,
  languageName,
  scriptRule,
  shortName,
  system,
  user,
  vocabularyRules,
} from './shared';
import type { Pitch } from './shared';

export const STATE_MARK = '###';
export const YOU = 'YOU';
export const LEARNER = 'LEARNER';

/* ───────────── opening ───────────── */

export interface OpeningOut {
  text: string;
  en: string;
  rom?: string;
}
export function openingSchema(rom: boolean): z.ZodType<OpeningOut> {
  return z.object({
    text: z.string(),
    ...(rom ? { rom: z.string() } : {}),
    en: z.string(),
  }) as unknown as z.ZodType<OpeningOut>;
}

export interface TaskBrief {
  lang: LangCode;
  variety?: string;
  /** The scenario as it is played this time (a variation is already merged in). */
  scenario: TaskScenario;
  /** What is different this time, when a variation is being played. */
  twist?: string;
  pitch: Pitch;
  vowelling?: 'full' | 'partial' | 'none';
  rom: boolean;
}

function scene(brief: TaskBrief): string {
  const s = brief.scenario;
  // "You are …" and "The person you are talking to …" matter: with the two roles only listed as
  // headings, a 12B model spoke the customer's line as the baker, six times out of six.
  const role = s.tutorRole.replace(/[.\s]+$/, '');
  const you = /^(?:first|two|both)\b/i.test(role) ? `You play more than one person, one at a time: ${role}` : `You are ${role}`;
  return `${you}. The person you are talking to is ${s.learnerRole.replace(/[.\s]+$/, '')}.\nPlace: ${s.setting.place} (${s.setting.country}). ${s.setting.scene}${thisTime(brief)}`;
}

/**
 * Some variations give the character's place to two people, one after the other or together. A
 * learner hears one voice and sees one column of lines, so who is speaking has to come out of
 * what is said: a name written in front of a line would be read as part of the language.
 */
const TWO_VOICES =
  'If YOUR CHARACTER describes more than one person, be only one of them in each turn, in the order given. Never write a name or a label in front of a line: when someone else starts to speak, let it show from what they say.';

/**
 * A learner may act on what a chemist tells them, scene or not. Where medicine is the subject the
 * character gives only the doses it was given.
 */
const MEDICAL = /pharmac|chemist|medicine|\bdoctor|\bnurse|clinic|hospital|paramedic|symptom/i;
const NO_INVENTED_DOSES =
  'Never state a dose, a strength or how often to take a medicine unless it is in THINGS YOUR CHARACTER KNOWS. Otherwise say to follow the leaflet or ask a doctor.';
const isMedical = (s: TaskScenario): boolean =>
  MEDICAL.test([s.title, s.tutorRole, s.setting.place, ...s.tutorFacts].join(' '));

/** A variation's twist, stated once more on its own: it outranks whatever it contradicts. */
function thisTime(brief: TaskBrief): string {
  return brief.twist
    ? `\nTHIS TIME: ${brief.twist} (This is what is different today. Where it disagrees with anything else here, it is right.)`
    : '';
}

/**
 * How the conversation is carried, by kind. A situation needs nothing more: the character does
 * their job. In a personal conversation the learner's own life is the content, so the character
 * draws them out; in a discussion the character has a view and defends it without lecturing.
 */
export function kindRules(scenario: Pick<TaskScenario, 'kind'>): string | null {
  switch (scenario.kind ?? 'situation') {
    case 'personal':
      return `THIS IS A PERSONAL CONVERSATION — two people getting to know each other, not a service\n${bullets([
        'Be curious about the learner. After they tell you something, ask ONE follow-up question about it: who with, where, why, what it was like.',
        'Now and then share a little about yourself: one short sentence, taken from THINGS YOUR CHARACTER KNOWS. Then hand the conversation back.',
        'Leave most of the talking to the learner. Your turns are shorter than theirs: one short sentence, or a sentence and a question.',
        'If they answer in one or two words, ask for more. Do not answer your own questions.',
        'Do not interview them with a list of unrelated questions: follow what they say.',
      ])}`;
    case 'discussion':
      return `THIS IS A DISCUSSION — you have a view of your own and you hold it\n${bullets([
        'Your opinions are in THINGS YOUR CHARACTER KNOWS. Give ONE reason at a time.',
        'When the learner makes a good point, concede it plainly and briefly. Then raise your next objection, or ask what they think about it.',
        'Do not give in at once, and do not change your mind without a reason from them.',
        'Keep every turn short: one or two short sentences. Never lecture, never list arguments.',
        'Ask for their reasons ("why?") rather than supplying reasons for them.',
      ])}`;
    default:
      return null;
  }
}

export const openingPrompt = {
  id: 'task-opening',
  version: 2,
  schema: openingSchema,

  build(brief: TaskBrief, maxWords: number): ChatMessage[] {
    const name = shortName(brief.lang);
    return [
      system(
        'You play a character in a role-play for a language learner. You speak simply and naturally, and only as your character.',
      ),
      user(
        // Without it a small model does not know who needs what: the metro clerk of a lost phone
        // opened with "Can you help me?".
        `${scene(brief)}\nWhat they have come for (never mention it, and never say their part of the conversation): ${brief.scenario.goal}\n\nWrite the first thing you say to them, in ${languageName(brief.lang, brief.variety)}.\n` +
          bullets([
            `At most ${maxWords} ${brief.lang === 'zh' ? 'characters' : 'words'}. A natural greeting or opening for this situation, with at most one question.`,
            `The learner is at CEFR ${brief.pitch.cefr}.`,
            ...vocabularyRules(brief.pitch, { live: true, variety: brief.variety, lang: brief.lang }),
            `Register: ${brief.scenario.register}.`,
            'Do not tell them what to say or what their goal is.',
            // In a shop, on the phone or in the street, one of the two needs something. (Not so
            // between friends: a personal talk or a discussion opens as people open them.)
            ...((brief.scenario.kind ?? 'situation') === 'situation'
              ? ['They are the one who needs something. Never ask them for the thing they have come to ask you for: greet them, or ask what they need.']
              : []),
            ...(brief.twist ? [TWO_VOICES] : []),
            scriptRule(brief.lang, brief.vowelling),
          ]) +
          `\n${allowedBlock(brief.pitch, { live: true })}\n${JSON_ONLY} Format:\n{"text":"<your line in ${name}>",${brief.rom ? '"rom":"<the same line in Latin letters>",' : ''}"en":"<its English meaning>"}`,
      ),
    ];
  },

  repair(
    brief: TaskBrief,
    maxWords: number,
    previous: OpeningOut | null,
    unknown: string[],
  ): ChatMessage[] {
    return [
      ...openingPrompt.build(brief, maxWords),
      ...(previous ? [{ role: 'assistant' as const, content: JSON.stringify(previous) }] : []),
      user(
        `${unknown.length ? `The learner does not know: ${unknown.join(', ')}. Say it with simpler words if there are natural ones. Never put in a word that means something else.` : 'That was not usable. Try again, following every rule.'} Same JSON format, JSON only.`,
      ),
    ];
  },
};

/* ───────────── system prompt for the live conversation ───────────── */

export const taskSystemPrompt = {
  id: 'task-system',
  version: 2,

  build(brief: TaskBrief): string {
    const s = brief.scenario;
    const language = languageName(brief.lang, brief.variety);
    const steps = s.successCriteria.map((c, i) => `${i + 1}. ${c}`).join('\n');
    return [
      `You are playing a character in a ${language} conversation with a language learner. Stay in character the whole time.`,
      `YOUR CHARACTER: ${s.tutorRole}\nTHE LEARNER PLAYS: ${s.learnerRole}\nPLACE: ${s.setting.place} (${s.setting.country}). ${s.setting.scene}${thisTime(brief)}`,
      s.tutorFacts.length
        ? `THINGS YOUR CHARACTER KNOWS (exact — say them only when they come up, and never change them${brief.twist ? '; where two of them disagree, the one listed first is right' : ''}):\n${bullets(s.tutorFacts)}`
        : null,
      kindRules(s),
      s.cultureNote ? `HOW YOUR CHARACTER BEHAVES: ${s.cultureNote}` : null,
      `THE LEARNER is at CEFR ${brief.pitch.cefr}.\n${bullets(vocabularyRules(brief.pitch, { live: true, variety: brief.variety, lang: brief.lang }))}${allowedBlock(brief.pitch, { live: true })}`,
      `HOW YOU SPEAK\n${bullets([
        `Only ${language}. Never English, never translations. Register: ${s.register}.`,
        scriptRule(brief.lang, brief.vowelling),
        'Speak as people of this place, age and job speak: their everyday words and their way of saying "you". Keep to it.',
        'Short, simple sentences, but whole and correct ones, never notes or fragments a native speaker would not say. At most one question at a time.',
        'Write prices, times and other numbers as digits (45), not as words.',
        'React to what the learner MEANS, the way a real person in your role would.',
        'Never correct, praise, explain or comment on their language. Never teach.',
        'Never tell them what to say, offer them the words they need, or finish their sentences. Let them do the work.',
        'If you cannot tell what they mean, say so in character and ask them to say it another way.',
        'Never repeat a line you have already said, and never ask what the learner has already told you.',
        'Do not end the conversation yourself. But when the learner says goodbye, let them go: one short goodbye, and no question.',
        ...(brief.twist ? [TWO_VOICES] : []),
        ...(isMedical(s) ? [NO_INVENTED_DOSES] : []),
      ])}`,
      `THE LEARNER'S GOAL (never mention it): ${s.goal}\nGOAL STEPS — you keep track of which have happened:\n${steps}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  },
};

/**
 * The edition of the instructions a live conversation is played with. Bump it (with the versions
 * above) when they change in a way that changes what the tutor says: a model's conversation test
 * only counts for the edition it was sat with (scripts/qualify).
 *   1  first edition
 *   2  the learner's words are what to build from, not the only words allowed; people let the
 *      learner go at a goodbye; no repeats; the everyday speech of the place
 */
export const LIVE_PROMPTS_EDITION = 2;

/* ───────────── one turn ───────────── */

export interface TurnBrief {
  lang: LangCode;
  variety?: string;
  systemPrompt: string;
  /** Transcript so far, oldest first, ending with the learner's newest message. */
  transcript: Array<{ who: 'tutor' | 'learner'; text: string }>;
  maxWords: number;
  steps: number;
}

export function renderTranscript(transcript: TurnBrief['transcript']): string {
  return transcript
    .map((t) => `${t.who === 'tutor' ? YOU : LEARNER}: ${t.text.replace(/\s+/g, ' ').trim()}`)
    .join('\n');
}

export const turnPrompt = {
  id: 'task-turn',
  version: 2,

  build(brief: TurnBrief): ChatMessage[] {
    const name = shortName(brief.lang);
    const unit = brief.lang === 'zh' ? 'characters' : 'words';
    return [
      system(brief.systemPrompt),
      user(
        `CONVERSATION SO FAR\n${renderTranscript(brief.transcript)}\n\n` +
          `Now write what ${YOU} say next: one reply in correct, natural ${name}, at most ${brief.maxWords} ${unit}, in character. Numbers as digits. Do not write the learner's part.\n` +
          `Then, on new lines, add exactly this block:\n` +
          `${STATE_MARK}\n` +
          `en: <English translation of your reply>\n` +
          `done: <which GOAL STEPS has the conversation above ALREADY completed? Only steps you can point to a line for. Their numbers, or the word none>\n` +
          `understood: <yes or no: could you tell what the learner meant in their last message?>\n` +
          `meant: <only if understood is no: your best guess at their last message, in correct ${name}>`,
      ),
    ];
  },

  /**
   * When a word of the line is in no word list or dictionary: the same line with the spelling
   * of those words put right, and nothing else touched.
   */
  fixSpelling(brief: TurnBrief, line: string, words: readonly string[]): ChatMessage[] {
    const language = languageName(brief.lang, brief.variety);
    return [
      system(
        `You proofread one line of ${language}. You correct spelling mistakes and change nothing else.`,
      ),
      user(
        `LINE\n${line}\n\nThese words may be misspelled: ${words.join(', ')}\n` +
          bullets([
            'If one of them is misspelled, write it correctly. If it is a correct word or a name, leave it exactly as it is.',
            'Do not change, add, remove or reorder any other word. Keep the punctuation.',
            `Write only the line, in ${shortName(brief.lang)}. No notes.`,
          ]),
      ),
    ];
  },

  /** Retry when the first attempt produced no usable line: ask for the line alone. */
  lineOnly(brief: TurnBrief): ChatMessage[] {
    return [
      system(brief.systemPrompt),
      user(
        `CONVERSATION SO FAR\n${renderTranscript(brief.transcript)}\n\nWrite only what ${YOU} say next: one reply in ${shortName(brief.lang)}, at most ${brief.maxWords} ${brief.lang === 'zh' ? 'characters' : 'words'}. No labels, no notes, nothing else.`,
      ),
    ];
  },

  /** When a sentence contradicted one of the character's fixed facts: that sentence alone, again. */
  fixFact(brief: TurnBrief, wrong: string, facts: readonly string[]): ChatMessage[] {
    return [
      system(
        `You fix one line of a role-play in ${languageName(brief.lang, brief.variety)}. You write only the fixed line.`,
      ),
      user(
        `FACTS\n${bullets([...facts])}\n\nThe character was about to say: "${wrong}"\nA price or time in it does not agree with the facts. Write the same sentence in ${shortName(brief.lang)} with the right numbers, as digits. Nothing else.`,
      ),
    ];
  },

  /** When the first sentence alone blew the talk budget. */
  shorten(brief: TurnBrief, tooLong: string): ChatMessage[] {
    return [
      system(brief.systemPrompt),
      user(
        `CONVERSATION SO FAR\n${renderTranscript(brief.transcript)}\n\nYou were about to say: "${tooLong}"\nThat is too long. Say the same thing in at most ${brief.maxWords} ${brief.lang === 'zh' ? 'characters' : 'words'} of ${shortName(brief.lang)}. Write only the reply.`,
      ),
    ];
  },
};

/* ───────────── judge (fallback, and reused by the debrief) ───────────── */

export interface JudgeOut {
  checks: Array<{ step: number; evidence: string; done: boolean }>;
  understood: boolean;
}
export const judgeSchema: z.ZodType<JudgeOut> = z.object({
  checks: z.array(z.object({ step: z.number(), evidence: z.string(), done: z.boolean() })),
  understood: z.boolean(),
});

export const judgePrompt = {
  id: 'task-judge',
  version: 2,
  schema: judgeSchema,

  build(scenario: TaskScenario, transcript: TurnBrief['transcript']): ChatMessage[] {
    const lines = transcript
      .map((t) => `${t.who === 'tutor' ? 'TUTOR' : LEARNER}: ${t.text.replace(/\s+/g, ' ').trim()}`)
      .join('\n');
    const steps = scenario.successCriteria.map((c, i) => `${i + 1}. ${c}`).join('\n');
    // Every step is spelled out in the example: small models copy its shape, so a one-entry example gets one entry back.
    const example = scenario.successCriteria
      .map((_, i) => `{"step":${i + 1},"evidence":"<the line, or none>","done":<true|false>}`)
      .join(',');
    return [
      system(
        'You check what has actually happened in a role-play conversation. You are strict: a step is done only if you can quote the line that shows it.',
      ),
      user(
        `In this role-play the LEARNER is ${scenario.learnerRole} and the TUTOR is ${scenario.tutorRole}.\nThe learner's goal: ${scenario.goal}\n\nSTEPS\n${steps}\n\nCONVERSATION\n${lines}\n\n` +
          `For each step:\n` +
          bullets([
            '"evidence": copy the one line of the conversation that shows the step has happened. If no line shows it yet, write "none".',
            '"done": true only if you found such a line. A question that has not been answered yet does not complete a step.',
          ]) +
          `\nAlso "understood": could the learner's last message be understood?\n\n${JSON_ONLY} One entry for EVERY step. Format:\n{"checks":[${example}],"understood":<true|false>}`,
      ),
    ];
  },
};
