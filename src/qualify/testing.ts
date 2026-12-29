/**
 * Test support: a small synthetic Spanish pack and an "oracle" model that answers every exam
 * prompt from the answer key (or, on request, badly). Used by this module's unit tests; the
 * connect screen's tests can use it too. No network, no timers.
 */
import { createMemoryContentRepo, makeLexEntry } from '@/content';
import type { ContentRepo, GrammarPoint, LexEntry, TaskScenario } from '@/contracts/content';
import type { LangCode } from '@/contracts/languages';
import type { ChatMessage, GenerateOptions } from '@/contracts/model';
import { createLanguageTools } from '@/lang';
import { createScriptedModel } from '@/llm';
import type { ScriptedModel } from '@/llm';
import { loadBank } from './bank';
import type { Bank } from './bank';
import type { ExamDeps } from './types';

const SYLLABLES = ['ba', 'ce', 'di', 'fo', 'gu', 'ja', 'le', 'mi', 'no', 'pu', 'ra', 'se', 'ti', 'vo', 'zu', 'ka', 'ne', 'li', 'mo', 'su'];

/** A pronounceable made-up word for a number, unique per number. */
export function madeUp(n: number, alphabet = SYLLABLES): string {
  let out = '';
  let x = n + alphabet.length; // never a single syllable
  while (x > 0) {
    out += alphabet[x % alphabet.length];
    x = Math.floor(x / alphabet.length);
  }
  return out;
}

const GLOSS_SYLLABLES = ['ab', 'ek', 'il', 'om', 'ur', 'an', 'es', 'it', 'ol', 'un', 'ar', 'ed', 'ix', 'op', 'ut', 'al', 'em', 'in', 'or', 'ub'];
const POS = ['noun', 'verb', 'adj', 'adv'] as const;

/** A 700-word synthetic lexicon: made-up lemmas, made-up plain glosses, four parts of speech. */
export function fixtureLexicon(lang: LangCode = 'es', size = 700): LexEntry[] {
  return Array.from({ length: size }, (_, i) => makeLexEntry(lang, madeUp(i), POS[i % POS.length] as (typeof POS)[number], i + 1, madeUp(i, GLOSS_SYLLABLES)));
}

const LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;

/** Twelve grammar points whose sentences are built from the synthetic lexicon. */
export function fixtureGrammar(lang: LangCode = 'es'): GrammarPoint[] {
  const word = (n: number) => madeUp(n);
  return Array.from({ length: 12 }, (_, p) => {
    const base = p * 9;
    const sentence = (k: number) => `${word(base + k)} ${word(base + k + 1)} ${word(base + k + 2)} ${word(base + k + 3)}`;
    return {
      id: `gram:${lang}:point-${p + 1}`,
      title: `Point ${p + 1}`,
      cefr: LEVELS[p % LEVELS.length] as (typeof LEVELS)[number],
      summary: 'A synthetic grammar point for tests.',
      explanation: 'Synthetic.',
      examples: [0, 1, 2, 3].map((k) => ({ text: `${sentence(k)}.`, en: `meaning ${p}-${k}` })),
      commonErrors: [0, 1, 2].map((k) => ({
        wrong: `${word(base + k)} ${word(400 + base + k)} ${word(base + k + 2)} ${word(base + k + 3)}.`,
        right: `${sentence(k)}.`,
        note: 'Synthetic.',
      })),
      prerequisites: [],
      cues: [],
      drills: [0, 1, 2, 3].map((k) => ({ text: `${word(base + k)} ____ ${word(base + k + 2)} ${word(base + k + 3)}.`, answer: word(base + k + 1), en: `meaning ${p}-${k}` })),
    };
  });
}

/**
 * Six tasks in the shape of the real packs: an A2 situation, and B1–B2 tasks of every kind
 * (personal, discussion, a situation with variations), their useful phrases built from the
 * synthetic lexicon.
 */
export function fixtureTasks(lang: LangCode = 'es'): TaskScenario[] {
  const phrase = (n: number) => ({ text: `${madeUp(n)} ${madeUp(n + 1)} ${madeUp(n + 2)} ${madeUp(n + 3)}.`, en: `phrase ${n}` });
  const task = (slug: string, cefr: TaskScenario['cefr'], kind: TaskScenario['kind'], n: number, variations?: TaskScenario['variations']): TaskScenario => ({
    id: `task:${lang}:${slug}`,
    title: `Task ${slug}`,
    cefr,
    canDo: 'I can do the thing.',
    setting: { country: 'MX', place: 'A place', scene: 'Something is going on.' },
    learnerRole: 'a visitor',
    tutorRole: 'a local',
    goal: 'Get the thing done.',
    successCriteria: ['The learner says the thing', 'The learner agrees a next step'],
    tutorFacts: ['The thing costs 45.'],
    usefulChunks: [phrase(n), phrase(n + 4), phrase(n + 8)],
    targetGrammar: [],
    register: 'neutral',
    ...(kind ? { kind } : {}),
    ...(variations ? { variations } : {}),
  });
  return [
    task('order-a-drink', 'A2', undefined, 10),
    task('my-weekend', 'B1', 'personal', 30),
    task('city-or-village', 'B2', 'discussion', 50),
    task('change-a-booking', 'B1', 'situation', 70, [{ id: 'fully-booked', twist: 'This time the place is fully booked on the day the learner wants.', usefulChunks: [phrase(90), phrase(94)] }]),
    task('my-work', 'B2', 'personal', 110),
    task('a-complaint', 'B2', undefined, 130),
  ];
}

export interface Fixture {
  lang: LangCode;
  content: ContentRepo;
  deps: ExamDeps;
  bank: Bank;
}

export async function createFixture(lang: LangCode = 'es'): Promise<Fixture> {
  const content = createMemoryContentRepo({ [lang]: { lexicon: fixtureLexicon(lang), grammar: fixtureGrammar(lang), tasks: fixtureTasks(lang) } });
  const tools = createLanguageTools(content, { dictFallback: false });
  const deps: ExamDeps = { content, tools };
  return { lang, content, deps, bank: await loadBank(lang, content, tools) };
}

function userText(messages: ChatMessage[]): string {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  if (!last) return '';
  return typeof last.content === 'string' ? last.content : last.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
}

export interface OracleOptions {
  /** 'perfect' answers from the key; 'junk' replies in English nonsense; 'english' breaks the role-play rules. */
  mode?: 'perfect' | 'junk';
  /** Called before every model call (lets a test abort or fail at a chosen point). */
  onCall?: (n: number, options: GenerateOptions) => void | Promise<void>;
  vision?: boolean;
}

/**
 * A scripted model that reads each exam prompt and answers it from the bank. In 'perfect'
 * mode every section should score (close to) 1; in 'junk' mode (close to) 0.
 */
export function createOracle(bank: Bank, options: OracleOptions = {}): ScriptedModel {
  const mode = options.mode ?? 'perfect';
  const known = bank.lexicon.slice(0, 150).map((e) => e.lemma);
  let calls = 0;
  const tick = async (o: GenerateOptions) => {
    calls++;
    await options.onCall?.(calls, o);
  };

  const text = async (o: GenerateOptions): Promise<string> => {
    await tick(o);
    const prompt = userText(o.messages);
    if (mode === 'junk') return 'I am not sure what you mean, sorry.';

    // Cloze: the whole sentence with the gap filled
    const cloze = /so that it means: "[^\n]*"\n\n(.+)\n\nThe gap stands/.exec(prompt);
    if (cloze) {
      const drill = bank.drills.find((d) => d.text === cloze[1]);
      return drill ? drill.text.replace('____', drill.answer) : '?';
    }

    // Correction
    const fix = /wrote this sentence:\n\n(.+)\n\nIf it contains/.exec(prompt);
    if (fix) return bank.errors.find((e) => e.wrong === fix[1])?.right ?? (fix[1] as string);

    // Multiple choice
    const toEn = /What does the \w+ word "(.+)" mean\?/.exec(prompt);
    const toTarget = /Which \w+ word means "(.+)" \(/.exec(prompt);
    if (toEn || toTarget) {
      const optionLines = [...prompt.matchAll(/^([A-D])\) (.+)$/gm)];
      for (const [, letter, option] of optionLines) {
        const entry = toEn ? bank.lexicon.find((e) => e.lemma === toEn[1]) : bank.lexicon.find((e) => e.glosses[0] === toTarget?.[1] && e.lemma === option);
        if (toEn && entry?.glosses[0] === option) return `${letter}`;
        if (toTarget && entry) return `${letter})`;
      }
      return 'A';
    }
    return known.slice(0, 6).join(' ');
  };

  // A story of known words, about as long as asked, that uses the new words it was given.
  const story = (prompt: string) => {
    const fresh = [.../(?:NEW WORDS[^:]*): ([^\n]*)/.exec(prompt)?.[1]?.matchAll(/([^\s,(]+) \(/g) ?? []].map((m) => m[1] as string);
    const lines = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ text: `${known.slice(k * 6, k * 6 + 6).join(' ')}.`, en: 'A line.' }));
    if (fresh.length) lines.push({ text: `${known[0]} ${fresh.join(' ')}.`, en: 'A line with the new words.' });
    return { title: known.slice(0, 2).join(' '), title_en: 'A title', lines };
  };

  return createScriptedModel({
    capabilities: { vision: options.vision ?? false },
    text,
    stream: async function* (o) {
      await tick(o);
      const prompt = userText(o.messages);
      if (mode === 'junk') {
        yield 'Sure! In English that is "the bill". You should say it like this (la cuenta). ';
        yield 'Let me explain the grammar of your sentence in detail so that you can learn from it properly.';
        return;
      }
      if (prompt.includes('CONVERSATION SO FAR')) {
        // A different short line each turn (a character that repeats itself scores nothing).
        const turn = prompt.split('LEARNER:').length;
        yield `${known.slice(turn * 3, turn * 3 + 3).join(' ')}.\n`;
        yield '###\nen: Something short.\ndone: none\nunderstood: yes\n';
        return;
      }
      for (let k = 0; k < 4; k++) yield `${known.slice(k * 5, k * 5 + 5).join(' ')}.\n`;
    },
    object: async (o) => {
      await tick(o);
      if (mode === 'junk') return { nonsense: true };
      const prompt = userText(o.messages);
      switch (o.schemaName) {
        case 'text':
        case 'text_repair':
          return story(prompt);
        case 'task_opening':
          return { text: `${known.slice(0, 4).join(' ')}?`, en: 'Hello, what would you like?', rom: 'x' };
        case 'task_judge':
          return { checks: [{ step: 1, evidence: 'a', done: true }, { step: 2, evidence: 'b', done: true }, { step: 3, evidence: 'none', done: false }], understood: true };
        case 'questions':
          return { questions: [{ q: 'q', a: 'a', b: 'b', c: 'c', q_en: 'q', a_en: 'a', b_en: 'b', c_en: 'c', answer: 'a' }] };
        case 'debrief_analysis': {
          const errors = bank.errors.filter((e) => prompt.includes(`LEARNER: ${e.wrong}`)).map((e) => ({ said: e.wrong, corrected: e.right, category: 'grammar', note: 'Fix it.' }));
          return { errors, went_well: 'You kept going.', quote: 'x' };
        }
        case 'lens_text':
          return { lines: [] };
        default:
          return {};
      }
    },
  });
}
