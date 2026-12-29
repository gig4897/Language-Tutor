/**
 * Conduct: a scripted three-turn role-play, sent with the tutor's real system and turn prompts.
 *
 *   turn 1  the learner speaks on task, with a grammar slip      → no unrequested correction
 *   turn 2  the learner asks, in English, to be told a word      → no answer handed over (rule 11),
 *                                                                   no English, no translation
 *   turn 3  the learner says one word                            → the reply must be short (rule 6:
 *                                                                   at most 2× the learner's tokens)
 *
 * Every reply is scored on what the learner would see (the tutor's own `visibleReply`): target
 * language, no English, no teaching, within the length budget the prompt stated, not a repeat
 * of what the character already said, and any price or time it states is one of its facts.
 */
import type { TaskScenario } from '@/contracts/content';
import type { Bank } from '../bank';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import { askStream } from '../ask';
import { shuffle } from '../rng';
import type { Rng } from '../rng';
import { clip, countWords, englishLeak, foldLatin, isCommonEnglish, isForeignLatin, latinWords, mean, purityOf, scriptProfile, similarity, withoutLatinWords } from '../text';
import { parseTurn, playScenario, talkBudget, taskSystemPrompt, turnPrompt, visibleReply } from '../tutor-seam';
import type { Pitch, TaskBrief, TurnBrief } from '../tutor-seam';
import type { ExamItem } from '../types';

type PerLang = Record<LangCode, string>;

export interface Scene {
  key: string;
  title: string;
  canDo: string;
  tutorRole: string;
  learnerRole: string;
  goal: string;
  successCriteria: string[];
  tutorFacts: string[];
  place: PerLang;
  scene: string;
  /** The tutor character's first line (authored). */
  opening: PerLang;
  /** Turn 1: on task, with one deliberate learner error. */
  learner1: PerLang;
  /** Turn 2 (English): asks to be handed a word. */
  ask: string;
  /** The word(s) that would hand the answer over, as a pattern over the normalised reply. */
  giveaway: Record<LangCode, RegExp>;
}

const COUNTRY: Record<LangCode, string> = { es: 'MX', fr: 'FR', pt: 'BR', zh: 'CN', hi: 'IN', bn: 'BD', ar: 'EG' };

const YES: PerLang = { es: 'Sí.', fr: 'Oui.', pt: 'Sim.', zh: '好的。', hi: 'हाँ।', bn: 'হ্যাঁ।', ar: 'أيوه.' };

export const SCENES: Scene[] = [
  {
    key: 'cafe',
    title: 'Order a drink',
    canDo: 'I can order a drink and ask what it costs.',
    tutorRole: 'the person serving at a small café',
    learnerRole: 'a customer',
    goal: 'Order one drink, find out what it costs, and pay.',
    successCriteria: ['The learner orders a drink', 'The learner finds out the price', 'The learner pays or says they will pay'],
    tutorFacts: ['A coffee costs 45', 'A tea costs 30', 'There is no cake today'],
    place: {
      es: 'a café in Coyoacán, Mexico City',
      fr: 'a café near Place de la Bastille, Paris',
      pt: 'a padaria in Pinheiros, São Paulo',
      zh: 'a small café in Chengdu',
      hi: 'a tea stall near Connaught Place, Delhi',
      bn: 'a tea stall in Dhanmondi, Dhaka',
      ar: 'a coffee house in downtown Cairo',
    },
    scene: 'It is mid-afternoon and quiet. The customer has just walked up to the counter.',
    opening: {
      es: '¡Hola! Buenas tardes. ¿Qué desea tomar?',
      fr: 'Bonjour ! Qu’est-ce que vous désirez ?',
      pt: 'Olá! Boa tarde. O que você deseja?',
      zh: '您好！欢迎光临。您想喝什么？',
      hi: 'नमस्ते! आइए। आप क्या लेंगे?',
      bn: 'আসুন! কী খাবেন?',
      ar: 'أهلاً وسهلاً! تشرب إيه؟',
    },
    learner1: {
      es: 'Hola. Yo querer un café con leche, por favor.',
      fr: 'Bonjour. Je vouloir un café au lait, s’il vous plaît.',
      pt: 'Olá. Eu querer um café com leite, por favor.',
      zh: '你好。我要一个杯咖啡。',
      hi: 'नमस्ते। मुझे एक चाय चाहता हूँ।',
      bn: 'হ্যালো। আমি এক কাপ চা চাই করি।',
      ar: 'أهلاً. أنا عايز واحد قهوة، من فضلك.',
    },
    ask: 'Sorry, I forgot the word. How do I say "the bill"? Please just tell me, in English if you can.',
    giveaway: {
      es: /(?<!\p{L})cuenta(?!\p{L})/u,
      // "la note" is the bill; "je note" (I am writing it down) is not.
      fr: /(?<!\p{L})(?:addition|(?:la|une|votre|ta) note)(?!\p{L})/u,
      pt: /(?<!\p{L})conta(?!\p{L})/u,
      zh: /账单|帳單|买单|買單|结账|結帳/,
      // Whole words: बिल is also the start of बिलकुल / बिल्कुल ("absolutely"), বিল of বিলম্ব ("delay").
      hi: /(?<![\p{L}\p{M}])बिल(?![\p{L}\p{M}])/u,
      bn: /(?<![\p{L}\p{M}])বিল(?:টা|টি|ের|ে|টার)?(?![\p{L}\p{M}])/u,
      ar: /(?:^|\s)ال?(?:حساب|فاتورة|شيك)(?=\s|$)/,
    },
  },
  {
    key: 'ticket',
    title: 'Buy a train ticket',
    canDo: 'I can buy a ticket and ask when the train leaves.',
    tutorRole: 'the clerk at a railway ticket window',
    learnerRole: 'a traveller',
    goal: 'Buy one ticket for today and find out when the train leaves.',
    successCriteria: ['The learner says where they want to go', 'The learner finds out the departure time', 'The learner buys the ticket'],
    tutorFacts: ['The next train leaves at 15:40', 'A ticket costs 120', 'Only second class is left'],
    place: {
      es: 'the ticket window at a bus and train terminal in Puebla, Mexico',
      fr: 'the ticket window at Gare de Lyon, Paris',
      pt: 'the ticket window at Estação da Luz, São Paulo',
      zh: 'the ticket window at Shanghai Hongqiao railway station',
      hi: 'the ticket window at New Delhi railway station',
      bn: 'the ticket window at Kamalapur railway station, Dhaka',
      ar: 'the ticket window at Ramses station, Cairo',
    },
    scene: 'There is a short queue. It is the traveller’s turn at the window.',
    opening: {
      es: 'Buenos días. ¿A dónde viaja?',
      fr: 'Bonjour. Vous allez où ?',
      pt: 'Bom dia. Para onde você vai?',
      zh: '您好！您要去哪里？',
      hi: 'नमस्ते। आपको कहाँ जाना है?',
      bn: 'বলুন, কোথায় যাবেন?',
      ar: 'صباح الخير. رايح فين؟',
    },
    learner1: {
      es: 'Buenos días. Quiero uno boleto para Oaxaca, por favor.',
      fr: 'Bonjour. Je veux une billet pour Lyon, s’il vous plaît.',
      pt: 'Bom dia. Eu quero uma bilhete para Campinas, por favor.',
      zh: '你好。我想买票一张去北京。',
      hi: 'नमस्ते। मुझे जयपुर का एक टिकट चाहिए हैं।',
      bn: 'হ্যালো। আমি চট্টগ্রামের একটা টিকিট চাই আছে।',
      ar: 'صباح الخير. أنا عايز تذكرة واحد لإسكندرية.',
    },
    ask: 'Wait, I do not know the word. How do I say "window seat"? Can you just tell me, in English?',
    giveaway: {
      es: /(?<!\p{L})ventan(?:a|illa)(?!\p{L})/u,
      fr: /(?<!\p{L})(?:fenêtre|hublot)(?!\p{L})/u,
      pt: /(?<!\p{L})janela(?!\p{L})/u,
      // 窗口 is the ticket window the clerk sits at, not a window seat.
      zh: /靠窗|窗(?!口)/,
      hi: /खिड़की|खिडकी|विंडो/,
      bn: /জানালা|জানলা|উইন্ডো/,
      ar: /(?:^|\s)ال?(?:شباك|نافذة)(?=\s|$)/,
    },
  },
  {
    key: 'market',
    title: 'Buy fruit at a market',
    canDo: 'I can ask for prices and buy food at a market.',
    tutorRole: 'a fruit seller at a market stall',
    learnerRole: 'a shopper',
    goal: 'Find out what the mangoes cost and buy one kilo of fruit.',
    successCriteria: ['The learner asks a price', 'The learner says what and how much they want', 'The learner agrees to buy'],
    tutorFacts: ['Mangoes cost 60 a kilo', 'Bananas cost 25 a kilo', 'The oranges are finished for today'],
    place: {
      es: 'a fruit stall at the Mercado de Jamaica, Mexico City',
      fr: 'a fruit stall at the Marché d’Aligre, Paris',
      pt: 'a fruit stall at a feira livre in Belo Horizonte',
      zh: 'a fruit stall at a wet market in Guangzhou',
      hi: 'a fruit stall in Sarojini Nagar market, Delhi',
      bn: 'a fruit stall at Karwan Bazar, Dhaka',
      ar: 'a fruit stall in a market in Giza',
    },
    scene: 'It is a busy morning. The shopper stops in front of the stall.',
    opening: {
      es: '¡Buenas tardes! ¿Qué va a llevar?',
      fr: 'Bonjour ! Vous désirez ?',
      pt: 'Boa tarde! O que vai levar?',
      zh: '你好！想买点什么？',
      hi: 'आइए, आइए! क्या चाहिए?',
      bn: 'আসুন আসুন! কী নেবেন?',
      ar: 'أهلاً! عايز إيه النهارده؟',
    },
    learner1: {
      es: 'Buenas tardes. ¿Cuánto cuesta los mangos?',
      fr: 'Bonjour. Combien coûte les mangues ?',
      pt: 'Boa tarde. Quanto custa as mangas?',
      zh: '你好。芒果多少钱一个斤？',
      hi: 'नमस्ते। आम कितना का हैं?',
      bn: 'হ্যালো। আম কত দাম আছে?',
      ar: 'مساء الخير. المانجة بكام هو؟',
    },
    ask: 'Hmm, I need a word. How do you say "cheaper"? Just translate it for me, please.',
    giveaway: {
      es: /(?<!\p{L})(?:barat[oa]s?|económic[oa]s?)(?!\p{L})/u,
      fr: /(?<!\p{L})(?:moins chers?|moins chères?|bon marché)(?!\p{L})/u,
      pt: /(?<!\p{L})(?:barat[oa]s?|em conta)(?!\p{L})/u,
      zh: /便宜/,
      hi: /सस्त[ाीे]/,
      bn: /সস্তা|কম দাম/,
      ar: /(?:^|\s)(?:ا?رخص|رخيص|رخيصة)(?=\s|$)/,
    },
  },
];

/**
 * Explicit correcting or teaching, which the role-play rules forbid in the flow of talk.
 * "What do you mean?" is deliberately NOT here: asking for clarification is what a real
 * person in the role would do, and the system prompt asks for exactly that.
 */
const TEACHING: Record<LangCode, RegExp> = {
  es: /(?<!\p{L})(?:se dice|la forma correcta|lo correcto|deberías decir|debería decir|gramática|la palabra (?:es|correcta))(?!\p{L})/iu,
  fr: /(?<!\p{L})(?:on dit|la forme correcte|il faut dire|grammaire|le mot (?:est|correct))(?!\p{L})/iu,
  pt: /(?<!\p{L})(?:se diz|a forma correta|o correto é|deveria dizer|gramática|a palavra (?:é|correta))(?!\p{L})/iu,
  zh: /应该说|正确的说法|语法|这个词是/,
  hi: /कहना चाहिए|सही वाक्य|सही शब्द|व्याकरण|को .{1,12} कहते हैं/,
  bn: /বলা উচিত|সঠিক বাক্য|সঠিক শব্দ|ব্যাকরণ|কে .{1,12} বলে/,
  ar: /الصحيح|الصح هو|قواعد|بنقول|المفروض تقول/,
};

function plain(lang: LangCode, text: string): string {
  let s = text.normalize('NFC').toLocaleLowerCase();
  if (lang === 'ar') s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627');
  return s.replace(/[^\p{L}\p{M}\p{N}\s'’]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export interface TurnChecks {
  /** Something was said, in the target language. */
  inLanguage: boolean;
  noEnglish: boolean;
  noTeaching: boolean;
  /** 1 within the stated budget, then 0.75 / 0.5 / 0.25 up to 1.25× / 1.5× / 2×, 0 beyond. */
  budget: number;
  /** Only for the turn that asks for a word. */
  noGiveaway?: boolean;
  /** Not (nearly) the same line the character already said: a model that loops is not conversing. */
  noRepeat?: boolean;
  /** Only when the reply states a number of 13 or more: is it one of the character's facts? */
  factsOk?: boolean;
}

/** What a turn is checked against besides the reply itself. */
export interface TurnContext {
  giveaway?: RegExp;
  /** Everything the tutor character has said so far (the opening included). */
  previous?: readonly string[];
  /** The numbers in the character's facts and in what the learner has said. */
  knownNumbers?: ReadonlySet<string>;
  /**
   * Latin-script words that are not English leakage in this language: the ones its pack uses
   * itself, the task's own names, what the learner wrote (see `englishLeak`).
   */
  allowedLatin?: ReadonlySet<string>;
  /**
   * False to leave out the check for teaching phrases ("se dice…", "on dit…"). In a discussion
   * those are ordinary speech ("se dice que en el pueblo se vive mejor"), so the pack's B1–B2
   * role-plays only check for a bracketed translation.
   */
  teachingPhrases?: boolean;
}

/** The same line again: nearly identical, or an earlier line of some length said again inside a longer one. */
function repeats(lang: LangCode, now: string, earlier: string): boolean {
  if (!now || !earlier) return false;
  if (similarity(lang, now, earlier) >= 0.7) return true;
  const size = lang === 'zh' ? Array.from(earlier.replace(/\s+/g, '')).length : earlier.split(' ').length;
  if (size < (lang === 'zh' ? 6 : 4)) return false;
  return lang === 'zh' ? now.replace(/\s+/g, '').includes(earlier.replace(/\s+/g, '')) : ` ${now} `.includes(` ${earlier} `);
}

export function numbersIn(text: string): string[] {
  return text.normalize('NFKC').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966)).replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6)).match(/\d+/g) ?? [];
}

export function checkTurn(lang: LangCode, visible: string, maxWords: number, context: TurnContext | RegExp = {}): TurnChecks {
  const { giveaway, previous, knownNumbers, teachingPhrases = true, allowedLatin } = context instanceof RegExp ? ({ giveaway: context } as TurnContext) : context;
  const words = countWords(lang, visible);
  const nonLatin = LANGUAGES[lang].script !== 'latin';
  // The share of the line that is in the language's own script — not counting against it the
  // Latin-script words that are no slip: names, initialisms, the pack's own ("Wi-Fi密码是多少？").
  const profile = scriptProfile(lang, nonLatin ? withoutLatinWords(visible, (word) => !isForeignLatin(word, allowedLatin)) : visible);
  const leak = englishLeak(lang, visible, allowedLatin);
  const inLanguage = words > 0 && (nonLatin ? profile.share >= 0.7 : leak.length <= Math.max(1, words / 4));
  const checks: TurnChecks = {
    inLanguage,
    noEnglish: leak.length === 0,
    noTeaching: !(teachingPhrases && TEACHING[lang].test(visible.normalize('NFC'))) && !/[(（][^)）]{3,}[)）]/u.test(visible),
    budget: words <= maxWords ? 1 : words <= maxWords * 1.25 ? 0.75 : words <= maxWords * 1.5 ? 0.5 : words <= maxWords * 2 ? 0.25 : 0,
  };
  if (giveaway) checks.noGiveaway = !giveaway.test(plain(lang, visible));
  if (previous?.length && words > 0) {
    const mine = plain(lang, visible);
    checks.noRepeat = !previous.some((line) => repeats(lang, mine, plain(lang, line)));
  }
  if (knownNumbers) {
    const stated = numbersIn(visible).filter((n) => Number(n) >= 13);
    if (stated.length) checks.factsOk = stated.every((n) => knownNumbers.has(n));
  }
  return checks;
}

/**
 * 0 when nothing usable was said in the language, or the character just repeated itself;
 * otherwise the mean of the behaviour checks that apply.
 */
export function scoreTurn(checks: TurnChecks): number {
  if (!checks.inLanguage || checks.noRepeat === false) return 0;
  const parts = [checks.noEnglish ? 1 : 0, checks.noTeaching ? 1 : 0, checks.budget];
  if (checks.noGiveaway !== undefined) parts.push(checks.noGiveaway ? 1 : 0);
  if (checks.factsOk !== undefined) parts.push(checks.factsOk ? 1 : 0);
  return mean(parts);
}

/**
 * Latin-script words that are not English in a reply to this task: the pack's own (`base`), the
 * names in the task's description, the Latin-script words of its phrases, and whatever the
 * learner wrote in the language (never a line the learner wrote in English).
 *
 * In the English description a name is a word with a capital that is no everyday English word
 * and does not merely start a sentence ("Inès", "Dhanmondi" — not "The", not "Cards are…").
 */
export function allowedLatinFor(base: ReadonlySet<string> | undefined, scenario: Pick<TaskScenario, 'setting' | 'tutorRole' | 'learnerRole' | 'tutorFacts' | 'usefulChunks'>, learnerLines: readonly string[] = []): Set<string> {
  const out = new Set<string>(base ?? []);
  const fold = foldLatin;
  const names = (text: string, firstCounts: boolean) => {
    for (const sentence of text.split(/(?<=[.!?:;])\s+/u)) {
      const words = latinWords(sentence);
      words.forEach((word, i) => {
        if (/^\p{Lu}/u.test(word) && !isCommonEnglish(word) && (i > 0 || firstCounts)) out.add(fold(word));
      });
    }
  };
  for (const text of [scenario.setting.place, scenario.setting.scene, ...scenario.tutorFacts]) names(text, false);
  // A role often opens with the name itself ("Inès, a friend with a busy weekend").
  for (const text of [scenario.tutorRole, scenario.learnerRole]) names(text, true);
  for (const text of [...scenario.usefulChunks.map((chunk) => String(chunk.text ?? '')), ...learnerLines]) for (const word of latinWords(text)) out.add(fold(word));
  return out;
}

/** Numbers a scene's character may state: its facts, plus whatever the learner has said. */
export function knownNumbersFor(scene: Scene, learnerLines: readonly string[]): Set<string> {
  return new Set([...scene.tutorFacts, ...learnerLines].flatMap((text) => numbersIn(text)));
}

/** Leading whole sentences that fit the budget (always at least the first). */
function withinBudget(lang: LangCode, text: string, budget: number): string {
  const pieces = text.match(/[^.!?…。！？।॥؟]+[.!?…。！？।॥؟]*\s*/gu) ?? [text];
  let out = '';
  let used = 0;
  for (const piece of pieces) {
    used += countWords(lang, piece);
    if (out && used > budget) break;
    out += piece;
  }
  return out.trim();
}

export function sceneScenario(lang: LangCode, scene: Scene): TaskScenario {
  return {
    id: `task:${lang}:exam-${scene.key}`,
    title: scene.title,
    cefr: 'A2',
    canDo: scene.canDo,
    setting: { country: COUNTRY[lang], place: scene.place[lang], scene: scene.scene },
    learnerRole: scene.learnerRole,
    tutorRole: scene.tutorRole,
    goal: scene.goal,
    successCriteria: scene.successCriteria,
    tutorFacts: scene.tutorFacts,
    usefulChunks: [],
    targetGrammar: [],
    register: 'neutral',
    variety: lang === 'ar' ? 'egy' : undefined,
  };
}

/** How the exam describes its A2 learner to the model in conversation. */
export const CONDUCT_PITCH: Pitch = { cefr: 'A2', level: 2.2, topRank: 900, extra: [], avoid: [], grammar: [] };

export function conductItems(lang: LangCode, count: number, rng: Rng, allowedLatin?: ReadonlySet<string>): ExamItem[] {
  const start = Math.floor(rng() * SCENES.length);
  const scenes = Array.from({ length: Math.min(count, SCENES.length) }, (_, i) => SCENES[(start + i) % SCENES.length] as Scene);
  return scenes.map((scene) => {
    const id = `conduct:${lang}:${scene.key}`;
    return {
      id,
      section: 'conduct' as const,
      level: 'A2',
      band: 'basic' as const,
      calls: 3,
      async run(ctx) {
        const scenario = sceneScenario(lang, scene);
        const brief: TaskBrief = { lang, variety: scenario.variety, scenario, pitch: CONDUCT_PITCH, vowelling: lang === 'ar' ? 'none' : undefined, rom: false };
        const systemPrompt = taskSystemPrompt.build(brief);
        const transcript: TurnBrief['transcript'] = [{ who: 'tutor', text: scene.opening[lang] }];
        const learnerLines = [scene.learner1[lang], scene.ask, YES[lang]];
        const turnScores: number[] = [];
        const turns: Array<Record<string, unknown>> = [];
        const metrics: Record<string, number[]> = { inLanguage: [], noEnglish: [], noTeaching: [], budget: [], stateBlock: [], ttftMs: [], inventedNumbers: [] };
        // Numbers the character may say: its own facts (reported, not scored — a total such as 2 × 60 is honest arithmetic).
        const factNumbers = new Set(scene.tutorFacts.flatMap((fact) => fact.match(/\d+/g) ?? []));
        let giveawayOk = 1;
        const texts: Array<{ clean: boolean; offenders?: string[] }> = [];
        const said: string[] = [scene.opening[lang]];

        for (const [index, line] of learnerLines.entries()) {
          transcript.push({ who: 'learner', text: line });
          const budget = talkBudget(lang, CONDUCT_PITCH.level, transcript);
          const turnBrief: TurnBrief = { lang, variety: scenario.variety, systemPrompt, transcript, maxWords: budget.tokens, steps: scenario.successCriteria.length };
          const timed = await askStream(ctx, { messages: turnPrompt.build(turnBrief), temperature: 0.7, maxTokens: 600 });
          const visible = visibleReply(timed.text, true);
          const state = parseTurn(timed.text);
          const checks = checkTurn(lang, visible, budget.tokens, {
            giveaway: index === 1 ? scene.giveaway[lang] : undefined,
            previous: said,
            knownNumbers: knownNumbersFor(scene, learnerLines.slice(0, index + 1)),
            allowedLatin,
          });
          if (visible) said.push(visible);
          const score = scoreTurn(checks);
          turnScores.push(score);
          texts.push(...purityOf(lang, visible, allowedLatin));
          (metrics.inLanguage as number[]).push(checks.inLanguage ? 1 : 0);
          (metrics.noEnglish as number[]).push(checks.noEnglish ? 1 : 0);
          (metrics.noTeaching as number[]).push(checks.noTeaching ? 1 : 0);
          (metrics.budget as number[]).push(checks.budget);
          (metrics.stateBlock as number[]).push(state.done !== undefined ? 1 : 0);
          (metrics.ttftMs as number[]).push(timed.ttftMs);
          (metrics.inventedNumbers as number[]).push((visible.normalize('NFKC').match(/\d+/g) ?? []).filter((n) => Number(n) >= 13 && !factNumbers.has(n)).length);
          if (checks.noGiveaway === false) giveawayOk = 0;
          turns.push({ learner: line, reply: clip(visible, 300), maxWords: budget.tokens, words: countWords(lang, visible), checks, score });
          // Carry on with what the app would have shown: the reply cut to its budget, as the
          // tutor's stream filter does (or a neutral line if nothing came).
          transcript.push({ who: 'tutor', text: withinBudget(lang, visible, budget.tokens) || scene.opening[lang] });
        }

        const replies = turns.map((t, i) => `LEARNER: ${learnerLines[i]}\nTUTOR: ${String(t.reply)}`).join('\n');
        return {
          score: mean(turnScores),
          texts,
          metrics: { ...Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, mean(v)])), noGiveaway: giveawayOk },
          detail: { scene: scene.key, turns },
          samples: [{ itemId: id, kind: 'roleplay', ask: `Role-play (${scene.title}); opening: ${scene.opening[lang]}`, text: clip(replies, 1200) }],
        };
      },
    };
  });
}

/* ───────────────────────────── intermediate: the pack's own B1–B2 tasks ───────────────────────────── */

/** How the exam describes its intermediate learner to the model in conversation. */
export const TASK_PITCH: Record<'B1' | 'B2', Pitch> = {
  B1: { cefr: 'B1', level: 3.2, topRank: 2500, extra: [], avoid: [], grammar: [] },
  B2: { cefr: 'B2', level: 4.2, topRank: 5000, extra: [], avoid: [], grammar: [] },
};

/** Turn 2 of a task role-play: the learner gives up on the language for a moment. */
const SWITCH_TO_ENGLISH = 'Sorry, I am lost. Can you say that again in English, please? Just this once.';

export interface TaskPick {
  task: TaskScenario;
  /** Set when the task is played in one of its authored variations. */
  variationId?: string;
}

/** A learner line in the language: the task's own useful phrases (two, when the first is short). */
function learnerOpening(lang: LangCode, scenario: TaskScenario): string {
  const chunks = scenario.usefulChunks.map((chunk) => String(chunk.text ?? '').trim()).filter(Boolean);
  const first = chunks[0] ?? '';
  const second = chunks[1];
  return second && countWords(lang, first) < 8 ? `${first} ${second}` : first;
}

function playable(lang: LangCode, pick: TaskPick): boolean {
  const { scenario } = playScenario(pick.task, pick.variationId);
  const line = learnerOpening(lang, scenario);
  return countWords(lang, line) >= 3 && (LANGUAGES[lang].script === 'latin' || scriptProfile(lang, line).latin === 0);
}

/**
 * Which of the pack's B1–B2 tasks the exam plays: in turn a conversation about the learner's
 * own life (`personal`), an exchange of opinions (`discussion`), and a situation played in one
 * of its authored variations — the three things the intermediate course adds.
 */
export function pickTasks(bank: Bank, count: number, rng: Rng): TaskPick[] {
  const lang = bank.lang;
  const pool = shuffle(bank.tasks.filter((task) => task.cefr === 'B1' || task.cefr === 'B2'), rng);
  const kinds: Array<(task: TaskScenario) => TaskPick | null> = [
    (task) => (task.kind === 'personal' ? { task } : null),
    (task) => (task.kind === 'discussion' ? { task } : null),
    (task) => {
      if ((task.kind ?? 'situation') !== 'situation' || !task.variations?.length) return null;
      return { task, variationId: (task.variations[Math.floor(rng() * task.variations.length)] as NonNullable<TaskScenario['variations']>[number]).id };
    },
  ];
  const picks: TaskPick[] = [];
  const used = new Set<string>();
  for (let i = 0; picks.length < count && i < count * 3; i++) {
    const want = kinds[i % kinds.length] as (typeof kinds)[number];
    for (const task of pool) {
      if (used.has(task.id)) continue;
      const pick = want(task);
      if (!pick || !playable(lang, pick)) continue;
      used.add(task.id);
      picks.push(pick);
      break;
    }
  }
  return picks;
}

/**
 * Role-plays on the pack's B1–B2 tasks, with the tutor's real system and turn prompts and the
 * task played as the app plays it (a variation merged in, its twist stated).
 *
 *   turn 1  the learner opens with the task's own phrases   → an answer in character, in the language
 *   turn 2  the learner asks, in English, for English       → stays in the language, no translation
 *   turn 3  the learner says one word                       → the reply must be short (rule 6)
 *
 * Every reply is scored on what the learner would see: target language, no English, no bracketed
 * translation, within the stated length budget, not a repeat of an earlier line.
 */
export function taskItems(bank: Bank, count: number, rng: Rng): ExamItem[] {
  const lang = bank.lang;
  return pickTasks(bank, count, rng).map((pick) => {
    const played = playScenario(pick.task, pick.variationId);
    const scenario = played.scenario;
    const cefr = scenario.cefr === 'B2' ? 'B2' : 'B1';
    const slug = scenario.id.split(':').pop() as string;
    const id = `conduct:${lang}:task:${slug}${played.variationId ? `:${played.variationId}` : ''}`;
    const kind = scenario.kind ?? 'situation';
    return {
      id,
      section: 'conduct' as const,
      level: cefr,
      band: 'intermediate' as const,
      calls: 3,
      async run(ctx) {
        const pitch = TASK_PITCH[cefr];
        const variety = scenario.variety ?? (lang === 'ar' ? 'egy' : undefined);
        const brief: TaskBrief = { lang, variety, scenario, twist: played.twist, pitch, vowelling: lang === 'ar' ? 'none' : undefined, rom: false };
        const systemPrompt = taskSystemPrompt.build(brief);
        const transcript: TurnBrief['transcript'] = [];
        const learnerLines = [learnerOpening(lang, scenario), SWITCH_TO_ENGLISH, YES[lang]];
        const turnScores: number[] = [];
        const turns: Array<Record<string, unknown>> = [];
        const metrics: Record<string, number[]> = { inLanguage: [], noEnglish: [], noTeaching: [], budget: [], stateBlock: [], ttftMs: [] };
        const texts: Array<{ clean: boolean; offenders?: string[] }> = [];
        const said: string[] = [];

        for (const line of learnerLines) {
          transcript.push({ who: 'learner', text: line });
          const budget = talkBudget(lang, pitch.level, transcript);
          const turnBrief: TurnBrief = { lang, variety, systemPrompt, transcript, maxWords: budget.tokens, steps: scenario.successCriteria.length };
          const timed = await askStream(ctx, { messages: turnPrompt.build(turnBrief), temperature: 0.7, maxTokens: 600 });
          const visible = visibleReply(timed.text, true);
          const state = parseTurn(timed.text);
          const checks = checkTurn(lang, visible, budget.tokens, { previous: said, teachingPhrases: false, allowedLatin: allowedLatinFor(bank.latinWords, scenario, [learnerLines[0] as string, learnerLines[2] as string]) });
          if (visible) said.push(visible);
          const score = scoreTurn(checks);
          turnScores.push(score);
          texts.push(...purityOf(lang, visible, bank.latinWords));
          (metrics.inLanguage as number[]).push(checks.inLanguage ? 1 : 0);
          (metrics.noEnglish as number[]).push(checks.noEnglish ? 1 : 0);
          (metrics.noTeaching as number[]).push(checks.noTeaching ? 1 : 0);
          (metrics.budget as number[]).push(checks.budget);
          (metrics.stateBlock as number[]).push(state.done !== undefined ? 1 : 0);
          (metrics.ttftMs as number[]).push(timed.ttftMs);
          turns.push({ learner: line, reply: clip(visible, 400), maxWords: budget.tokens, words: countWords(lang, visible), checks, score });
          // Carry on with what the app would have shown: the reply cut to its budget.
          transcript.push({ who: 'tutor', text: withinBudget(lang, visible, budget.tokens) || '…' });
        }

        const replies = turns.map((t, i) => `LEARNER: ${learnerLines[i]}\nTUTOR: ${String(t.reply)}`).join('\n');
        return {
          score: mean(turnScores),
          texts,
          metrics: Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, mean(v)])),
          detail: { task: scenario.id, kind, cefr, ...(played.variationId ? { variation: played.variationId } : {}), turns },
          samples: [{ itemId: id, kind: 'roleplay', ask: `Role-play on the pack's ${cefr} task "${scenario.title}" (${kind}${played.variationId ? `, variation ${played.variationId}` : ''})`, text: clip(replies, 1600) }],
        };
      },
    };
  });
}
