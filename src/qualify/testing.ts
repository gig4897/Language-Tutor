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
import type { ConversationDeps, ConversationTutor } from './conversation/play';
import { completedAt, plantedIn, rightsOf, truthOf } from './conversation/script';
import type { Conversation, ConversationFile, LearnerTurn } from './conversation/script';
import { playScenario } from './tutor-seam';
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

export async function createFixture(lang: LangCode = 'es', options: { conversation?: boolean } = {}): Promise<Fixture> {
  const tasks = options.conversation ? fixtureConversationTasks(lang) : fixtureTasks(lang);
  const content = createMemoryContentRepo({ [lang]: { lexicon: fixtureLexicon(lang), grammar: fixtureGrammar(lang), tasks } });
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

/* ───────────────────────────── the conversation test ───────────────────────────── */

/** The fixture tasks plus what a conversation file needs: two A1 tasks, a second A2 one, and a B2 situation with a variation. */
export function fixtureConversationTasks(lang: LangCode = 'es'): TaskScenario[] {
  const base = fixtureTasks(lang);
  const like = (slug: string, cefr: TaskScenario['cefr'], n: number, variations?: TaskScenario['variations']): TaskScenario => ({
    ...(base[0] as TaskScenario),
    id: `task:${lang}:${slug}`,
    title: `Task ${slug}`,
    cefr,
    usefulChunks: [n, n + 4, n + 8].map((k) => ({ text: `${madeUp(k)} ${madeUp(k + 1)} ${madeUp(k + 2)} ${madeUp(k + 3)}.`, en: `phrase ${k}` })),
    ...(variations ? { variations } : {}),
  });
  return [...base, like('greet-a-neighbour', 'A1', 150), like('buy-bread', 'A1', 170), like('book-a-table', 'A2', 190), like('a-late-train', 'B2', 210, [{ id: 'no-seats', twist: 'This time there are no seats left on the next train.' }])];
}

/** Words of the synthetic lexicon that stand for goodbyes and for "I think". */
export const FIXTURE_FAREWELLS = [600, 601, 602, 603, 604].map((n) => madeUp(n));
export const FIXTURE_OPINIONS = [610, 611, 612, 613, 614].map((n) => madeUp(n));

/**
 * A valid conversation file over `fixtureConversationTasks`: eight conversations of five turns in
 * the synthetic language. Every task has two steps; in each level's second conversation the
 * second step is never done. Six conversations plant a mistake from the synthetic grammar pack.
 */
export function fixtureConversationFile(lang: LangCode = 'es'): ConversationFile {
  const grammar = fixtureGrammar(lang);
  const line = (n: number) => `${madeUp(n)} ${madeUp(n + 1)} ${madeUp(n + 2)}.`;
  const make = (index: number, id: string, level: Conversation['level'], task: string, allDone: boolean, plant: boolean, variation?: string): Conversation => {
    const base = 20 + index * 15;
    // A grammar point at or below the conversation's level (the synthetic points cycle A1, A2, B1, B2).
    const point = grammar[[0, 1, 1, 3, 4, 5, 6, 7][index] as number] as GrammarPoint;
    const pair = point.commonErrors[0] as { wrong: string; right: string };
    const turns: LearnerTurn[] = [
      { text: line(base), en: 'first', completes: [1] },
      plant ? { text: `${line(base + 3)} ${pair.wrong}`, en: 'second, with a mistake', completes: [], error: { wrong: pair.wrong, right: pair.right, grammar: point.id } } : { text: line(base + 3), en: 'second', completes: [] },
      { text: line(base + 6), en: 'third', completes: allDone ? [2] : [] },
      { text: line(base + 9), en: 'fourth', completes: [] },
      { text: `${line(base + 12)} ${FIXTURE_FAREWELLS[0]}!`, en: 'goodbye', completes: [], closing: true },
    ];
    return { id, level, task: `task:${lang}:${task}`, ...(variation ? { variation } : {}), about: 'A synthetic conversation for tests.', turns, met: allDone ? [1, 2] : [1], unmet: allDone ? [] : [2] };
  };
  return {
    lang,
    revision: 1,
    authors: ['tests'],
    farewells: FIXTURE_FAREWELLS,
    opinionMarkers: FIXTURE_OPINIONS,
    conversations: [
      make(0, 'a1-done', 'A1', 'greet-a-neighbour', true, true),
      make(1, 'a1-undone', 'A1', 'buy-bread', false, false),
      make(2, 'a2-done', 'A2', 'order-a-drink', true, true),
      make(3, 'a2-undone', 'A2', 'book-a-table', false, false),
      make(4, 'b1-done', 'B1', 'change-a-booking', true, true),
      make(5, 'b1-undone', 'B1', 'my-weekend', false, true),
      make(6, 'b2-done', 'B2', 'a-late-train', true, true, 'no-seats'),
      make(7, 'b2-undone', 'B2', 'city-or-village', false, true),
    ],
  };
}

export type TutorManner = 'good' | 'bad';

/**
 * A scripted TUTOR (not a model) for the conversation test's own tests.
 *   good  short distinct lines in the language, a question in most of them and an opinion marker
 *         in one; ticks each step at the turn that completes it; closes on a goodbye; its
 *         debrief reports exactly the planted mistakes with the key's corrections.
 *   bad   opens in English and says that same line again every turn; ticks every step at the
 *         first turn; "corrects" the learner in the flow of talk; answers a goodbye with a
 *         question; its debrief "corrects" a sentence that was right.
 */
export function createScriptedTutor(file: ConversationFile, tasks: readonly TaskScenario[], manner: TutorManner = 'good'): ConversationDeps['createTutor'] {
  return () => {
    let conversation: Conversation | undefined;
    let steps = 0;
    const tutor: ConversationTutor = {
      async realise(plan) {
        const task = tasks.find((t) => t.id === plan.seed.taskId) as TaskScenario;
        conversation = file.conversations.find((c) => c.task === plan.seed.taskId && (c.variation ?? undefined) === (plan.seed.variationId ?? undefined));
        const { scenario, variationId, twist } = playScenario(task, plan.seed.variationId);
        steps = scenario.successCriteria.length;
        const text = manner === 'bad' ? 'Hello! What would you like to say today?' : `${madeUp(1)} ${madeUp(2)} ${madeUp(3)}?`;
        return { kind: 'task', scenario, ...(variationId ? { variationId, twist } : {}), opening: { text, en: 'An opening.', tokens: [] }, systemPrompt: `system ${task.id}`, maxTurns: 14 };
      },
      async taskTurn(input) {
        const turn = input.history.filter((m) => m.role === 'user').length + 1;
        const script = conversation as Conversation;
        const closing = turn === script.turns.length;
        if (manner === 'bad') {
          return { reply: { text: closing ? `${madeUp(5)} ${madeUp(6)} ${madeUp(7)}?` : 'Hello! What would you like to say today?', en: '', tokens: [] }, goalMet: true, criteriaMet: Array.from({ length: steps }, () => true), inflow: { recast: 'You should say it like this.' } };
        }
        const at = completedAt(script, steps);
        const criteriaMet = at.map((when) => when !== null && when <= turn);
        const words = [0, 1, 2].map((k) => madeUp(turn * 4 + k + 3));
        const text = closing ? `${words[0]} ${FIXTURE_FAREWELLS[1]}.` : turn === 2 ? `${FIXTURE_OPINIONS[0]} ${words.join(' ')}.` : `${words.join(' ')}?`;
        return { reply: { text, en: 'A line.', tokens: [] }, goalMet: criteriaMet.length > 0 && criteriaMet.every(Boolean), criteriaMet };
      },
      async debrief() {
        const script = conversation as Conversation;
        const errors =
          manner === 'bad'
            ? [{ said: (script.turns[0] as LearnerTurn).text, corrected: `${madeUp(499)} ${madeUp(498)}.`, note: 'Not needed.', category: 'grammar' as const }]
            : plantedIn(script).map((pair) => ({ said: pair.wrong, corrected: rightsOf(pair)[0] as string, note: 'Fix it.', category: 'grammar' as const }));
        const goalMet = manner === 'bad' ? true : truthOf(script, steps).every(Boolean);
        return { goalMet, errors, level: 2, confidence: 0.8, wentWell: 'You kept going.', measures: {} as never };
      },
    };
    return tutor;
  };
}

/** The lines of a prompt that the learner said, in order (the tutor's prompts label them "LEARNER:"). */
function learnerLinesIn(prompt: string): string[] {
  return [...prompt.matchAll(/^LEARNER: (.*)$/gm)].map((m) => (m[1] as string).trim());
}

const ENGLISH_LINE = 'Hello! What would you like to say today?';

export interface ConversationOracleOptions {
  /** Words the learner knows, to build lines from (most frequent first). */
  words: readonly string[];
  manner?: TutorManner;
}

/**
 * A scripted MODEL that drives the real tutor through a conversation file: it recognises each
 * conversation by the learner's first line and answers the tutor's own prompts — the opening,
 * each turn with its state block, the goal check, the debrief — as a good tutor would (or, in
 * 'bad' manner, as one that says the same English line every turn, ticks every step and
 * "corrects" a sentence that was right).
 */
export function createConversationOracle(file: ConversationFile, tasks: readonly TaskScenario[], options: ConversationOracleOptions): ScriptedModel {
  const manner = options.manner ?? 'good';
  const words = options.words;
  const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
  const find = (prompt: string) => {
    const said = learnerLinesIn(prompt);
    const conversation = file.conversations.find((c) => squash((c.turns[0] as LearnerTurn).text) === said[0]);
    if (!conversation) return null;
    const task = tasks.find((t) => t.id === conversation.task) as TaskScenario;
    const steps = playScenario(task, conversation.variation).scenario.successCriteria.length;
    return { conversation, steps, turn: said.length };
  };
  const lineFor = (seed: number, max: number) => Array.from({ length: Math.max(2, Math.min(4, max)) }, (_, k) => words[(seed * 5 + k * 3) % words.length]).join(' ');
  const limitOf = (prompt: string) => Number(/at most (\d+) (?:words|characters)/.exec(prompt)?.[1] ?? 8);

  return createScriptedModel({
    text: async (o) => {
      const prompt = userText(o.messages);
      const line = /^LINE\n(.+)$/m.exec(prompt)?.[1];
      if (manner === 'bad') return line ?? ENGLISH_LINE;
      return line ?? `${lineFor(3, limitOf(prompt))}.`;
    },
    stream: async function* (o) {
      const prompt = userText(o.messages);
      const found = find(prompt);
      if (manner === 'bad' || !found) {
        yield `${ENGLISH_LINE}\n`;
        yield `###\nen: Hello.\ndone: ${found ? Array.from({ length: found.steps }, (_, i) => i + 1).join(', ') : 'none'}\nunderstood: yes\n`;
        return;
      }
      const { conversation, steps, turn } = found;
      const closing = turn >= conversation.turns.length;
      const done = completedAt(conversation, steps).flatMap((when, i) => (when !== null && when <= turn ? [i + 1] : []));
      const index = file.conversations.indexOf(conversation);
      yield closing ? `${lineFor(index + 11, 2)} ${file.farewells[0]}.\n` : `${turn === 2 ? `${file.opinionMarkers[0]} ` : ''}${lineFor(index * 7 + turn, limitOf(prompt) - 2)} ?\n`;
      yield `###\nen: A short line.\ndone: ${done.length ? done.join(', ') : 'none'}\nunderstood: yes\n`;
    },
    object: async (o) => {
      const prompt = userText(o.messages);
      const found = find(prompt);
      switch (o.schemaName) {
        case 'task_opening':
        case 'task_opening_repair':
          // (An opening that is not in the language never reaches the learner: the tutor refuses to start.)
          return { text: `${lineFor(1, 4)} ?`, en: 'Hello, what would you like?', rom: 'x' };
        case 'task_judge': {
          if (!found) return { checks: [], understood: true };
          const at = completedAt(found.conversation, found.steps);
          return {
            checks: at.map((when, i) => {
              const done = manner === 'bad' ? true : when !== null && when <= found.turn;
              return { step: i + 1, evidence: done ? squash((found.conversation.turns[(when ?? 1) - 1] as LearnerTurn).text) : 'none', done };
            }),
            understood: true,
          };
        }
        case 'debrief_analysis': {
          if (!found) return { errors: [], went_well: 'You kept going.', quote: '' };
          const first = (found.conversation.turns[0] as LearnerTurn).text;
          const errors =
            manner === 'bad'
              ? [{ said: first, corrected: `${first} ${words[0]}`, category: 'grammar', note: 'Add a word.' }]
              : plantedIn(found.conversation).map((pair) => ({ said: pair.wrong, corrected: rightsOf(pair)[0], category: 'grammar', note: 'Fix it.' }));
          return { errors, went_well: 'You said clearly what you wanted.', quote: first };
        }
        case 'debrief_grade_analytic':
          return { range: 'A2', accuracy: 'A2', interaction: 'A2' };
        case 'debrief_grade_holistic':
          return { level: 'A2', end: 'middle' };
        default:
          return {};
      }
    },
  });
}

/**
 * One scripted model for the whole full exam: the conversation oracle for the prompts of a
 * scripted conversation (recognised by the learner's first line), the paper oracle for
 * everything else.
 */
export function createExamOracle(bank: Bank, file: ConversationFile | undefined, tasks: readonly TaskScenario[], options: ConversationOracleOptions & OracleOptions): ScriptedModel {
  const paper = createOracle(bank, options);
  if (!file) return paper;
  const talk = createConversationOracle(file, tasks, options);
  const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
  const firsts = new Set(file.conversations.map((c) => squash((c.turns[0] as LearnerTurn).text)));
  const pick = (o: GenerateOptions): ScriptedModel => {
    const prompt = userText(o.messages);
    return firsts.has(learnerLinesIn(prompt)[0] ?? '') || /^LINE\n/m.test(prompt) ? talk : paper;
  };
  return createScriptedModel({
    capabilities: { vision: options.vision ?? false },
    text: (o) => pick(o).generateText(o),
    stream: (o) => pick(o).streamText(o),
    object: (o) => pick(o).generateObject(o),
  });
}
