/**
 * Graded text: stories, dialogues, speed-reading texts, culture notes and slang in context.
 *
 * SCHEMA (the same for all of them — target-language lines with their English meaning):
 *   { "title": string, "title_en": string,
 *     "lines": [ { "text": string, "en": string, "rom"?: string, "speaker"?: string } ] }
 *   `rom` is requested only for hi/bn; `speaker` only for dialogues.
 *
 * Tokens, glosses, pinyin, known/new flags and coverage are computed locally afterwards.
 */
import { z } from 'zod';
import type { ChatMessage, CultureNote, LangCode, SlangEntry } from '@/contracts';
import type { Problem } from '../verify';
import {
  allowedBlock,
  assistant,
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

export interface TextOut {
  title: string;
  title_en: string;
  lines: Array<{ text: string; en: string; rom?: string; speaker?: string }>;
}

export function textSchema(options: { rom: boolean; speaker: boolean }): z.ZodType<TextOut> {
  const line = z.object({
    ...(options.speaker ? { speaker: z.string() } : {}),
    text: z.string(),
    ...(options.rom ? { rom: z.string() } : {}),
    en: z.string(),
  });
  return z.object({
    title: z.string(),
    title_en: z.string(),
    lines: z.array(line),
  }) as unknown as z.ZodType<TextOut>;
}

export interface TextBrief {
  kind: 'story' | 'speedread' | 'culture' | 'slang';
  lang: LangCode;
  variety?: string;
  pitch: Pitch;
  lengthTokens: number;
  /**
   * A beginner's micro-text (rule 3): two short sentences, and hardly a word beyond the new
   * ones. Checked afterwards; a text that carries more than five never-met words is not used.
   */
  micro?: boolean;
  vowelling?: 'full' | 'partial' | 'none';
  rom: boolean;
  dialogue: boolean;
  names: string[];
  newWords: Array<{ word: string; en: string }>;
  reviewWords: string[];
  topic?: string;
  culture?: CultureNote;
  slang?: SlangEntry;
}

const SYSTEM =
  'You write short, correct, natural texts for language learners. You follow vocabulary limits exactly, because a text with unknown words is useless to the learner.';

function unit(lang: LangCode): string {
  return lang === 'zh' ? 'characters' : 'words';
}

function example(brief: TextBrief): string {
  const name = shortName(brief.lang);
  const fields = [
    brief.dialogue ? '"speaker":"<name>"' : null,
    `"text":"<one ${name} sentence>"`,
    brief.rom ? '"rom":"<the same sentence in Latin letters>"' : null,
    '"en":"<its English meaning>"',
  ].filter(Boolean);
  return `{"title":"<short title in ${name}>","title_en":"<the title in English>","lines":[{${fields.join(',')}}]}`;
}

function opening(brief: TextBrief): string {
  const language = languageName(brief.lang, brief.variety);
  const who = brief.names.slice(0, 2).join(' and ');
  switch (brief.kind) {
    case 'culture':
      return `Write a very short text in ${language} for a language learner at CEFR ${brief.pitch.cefr}. It must tell the reader the FACTS below and nothing else.`;
    case 'slang':
      return `Write a very short dialogue (2 to 4 lines) in ${language} between ${who} for a language learner at CEFR ${brief.pitch.cefr}. It must show the expression "${brief.slang?.term ?? ''}" being used naturally, once.`;
    case 'speedread':
      return `Write a very short, easy ${brief.dialogue ? `dialogue between ${who}` : 'story'} in ${language} for a language learner at CEFR ${brief.pitch.cefr} to read quickly. Every word must already be familiar to them.`;
    default:
      return `Write a very short ${brief.dialogue ? `dialogue between ${who}` : 'story'} in ${language} for a language learner at CEFR ${brief.pitch.cefr}.`;
  }
}

function facts(brief: TextBrief): string {
  if (brief.kind === 'culture' && brief.culture) {
    const where = [brief.culture.region.place, brief.culture.region.country]
      .filter(Boolean)
      .join(', ');
    return `\nFACTS (${brief.culture.title}; ${where}):\n${brief.culture.en}\n`;
  }
  if (brief.kind === 'slang' && brief.slang) {
    const s = brief.slang;
    return `\nABOUT THE EXPRESSION (use only this information):\n${bullets([
      `Meaning: ${s.meaning}`,
      s.literal ? `Literally: ${s.literal}` : null,
      `Who uses it and when: ${s.usage}`,
      `Register: ${s.register}. Used in: ${s.regions.join(', ')}.`,
      `Example: ${s.example.text} (${s.example.en})`,
    ])}\n`;
  }
  return '';
}

function rules(brief: TextBrief): string {
  const strict = brief.kind === 'speedread';
  const language = languageName(brief.lang, brief.variety);
  const maxWords = maxSentenceWords(brief.pitch.level);
  const micro = !!brief.micro && brief.kind !== 'slang';
  return bullets([
    brief.kind === 'slang' || micro
      ? null
      : `About ${brief.lengthTokens} ${unit(brief.lang)} in total.`,
    micro
      ? `EXACTLY two sentences, each ${brief.lang === 'zh' ? 'of at most 8 characters' : 'of at most 6 words'}. This is for someone in their very first lessons.`
      : brief.lang === 'zh'
        ? 'Short sentences.'
        : `Short sentences, at most ${maxWords} words each.`,
    micro
      ? `Besides the ${brief.kind === 'culture' ? 'key terms' : 'NEW WORDS'}, use as few other words as you can: at most two words the learner may not know yet, and only the very commonest ones.`
      : null,
    brief.kind === 'culture'
      ? 'Say only what the FACTS say. Do not add any name, date, number, place or claim that is not there. You may leave facts out to keep it simple.'
      : null,
    brief.kind === 'slang'
      ? 'Do not use any other slang, and do not explain the expression inside the dialogue.'
      : null,
    ...vocabularyRules(brief.pitch, {
      strict,
      newWords: brief.newWords.length > 0,
      lang: brief.lang,
    }),
    brief.newWords.length
      ? `${brief.kind === 'culture' ? 'Use these key terms exactly as written' : 'Include each of these NEW WORDS once or twice'}: ${brief.newWords.map((w) => `${w.word} (${w.en})`).join(', ')}.`
      : null,
    strict ? 'No new or unusual words at all.' : null,
    brief.reviewWords.length
      ? `Try to reuse some of these: ${brief.reviewWords.join(', ')}.`
      : null,
    brief.names.length && brief.kind !== 'culture'
      ? `The only people's names you may use: ${brief.names.join(', ')}.`
      : null,
    brief.topic && (brief.kind === 'story' || brief.kind === 'speedread')
      ? `Topic, if the allowed words permit: ${brief.topic}.`
      : null,
    scriptRule(brief.lang, brief.vowelling),
    `Correct, natural ${language}. One sentence per line.`,
  ]);
}

function body(brief: TextBrief): string {
  return `${opening(brief)}\n${facts(brief)}\nRULES\n${rules(brief)}\n${allowedBlock(brief.pitch)}`;
}

export const textPrompt = {
  id: 'text',
  version: 1,
  schema: textSchema,

  build(brief: TextBrief): ChatMessage[] {
    return [system(SYSTEM), user(`${body(brief)}\n${JSON_ONLY} Format:\n${example(brief)}`)];
  },

  /** One repair turn naming exactly what was wrong. */
  repair(brief: TextBrief, previous: TextOut | null, problem: Problem): ChatMessage[] {
    const issues = bullets([
      problem.unknown.length
        ? `The learner does not know these words: ${problem.unknown.join(', ')}. Rewrite those sentences using simpler${brief.pitch.allowed ? ' ALLOWED' : ' very common'} words, or remove them.`
        : null,
      problem.missing.length
        ? `These words were left out and must appear: ${problem.missing.join(', ')}.`
        : null,
      problem.violations.length
        ? `These are not in the given information — remove them: ${problem.violations.join(', ')}.`
        : null,
      !problem.unknown.length && !problem.missing.length && !problem.violations.length
        ? `The text was not usable. Write it again in ${languageName(brief.lang, brief.variety)}, following every rule.`
        : null,
    ]);
    const base = textPrompt.build(brief);
    return [
      ...base,
      ...(previous ? [assistant(JSON.stringify(previous))] : []),
      user(
        `That text does not work for this learner yet.\n${issues}\nKeep the rest. Same JSON format, JSON only.`,
      ),
    ];
  },

  /** Last resort for models that cannot produce JSON at all: one line per sentence. */
  plain(brief: TextBrief): ChatMessage[] {
    const name = shortName(brief.lang);
    const flat: TextBrief = { ...brief, dialogue: brief.kind === 'slang' ? brief.dialogue : false };
    return [
      system(SYSTEM),
      user(
        `${body(flat)}\nFormat — plain text, one sentence per line, exactly like this:\n<${name} sentence> | <English meaning>\nThe first line is the title: <${name} title> | <English title>\nNo other text.`,
      ),
    ];
  },

  parsePlain(raw: string): TextOut | null {
    const rows = raw
      .split(/\r?\n/)
      .map((row) => row.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
      .filter((row) => row.includes('|'))
      .map((row) => {
        const [text = '', ...rest] = row.split('|');
        return { text: text.trim(), en: rest.join('|').trim() };
      })
      .filter((row) => row.text.length > 0 && !/^<.*>$/.test(row.text));
    if (rows.length < 2) return null;
    const [title, ...lines] = rows;
    return { title: title?.text ?? '', title_en: title?.en ?? '', lines };
  },
};
