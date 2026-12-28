/**
 * Test support for the engine: an in-memory ContentRepo, an event log that fills in envelope
 * fields, a seeded random source and a simulated learner who works through whatever
 * nextActivity serves. Not part of the public surface; imported by the tests in this directory.
 */
import type { ActivityPlan, Sentence, TextToken } from '@/contracts/activity';
import type {
  CheckpointPack,
  Chunk,
  ContentRepo,
  CultureNote,
  GrammarPoint,
  LexEntry,
  ScriptUnit,
  SlangEntry,
  SoundContrast,
  TaskScenario,
} from '@/contracts/content';
import { cefrToB, rankToB } from '@/contracts/difficulty';
import { LANGUAGES, type Cefr, type LangCode } from '@/contracts/languages';
import type { ItemSource, LearnEvent, NewEvent, Profile, Skill } from '@/contracts/learner';
import { logistic } from './ability';
import type { LearningEngine } from './engine';
import { isKnown } from './known';
import { intervalDays, retrievability, reviewMemory, type MemoryState } from './memory';
import { ABILITY_SLOPE, DAY_MS, HOUR_MS, MINUTE_MS } from './params';
import { emptyProfile } from './profile';
import * as record from './record';
import type { EngineState } from './state';

/* ───────────────────────────── deterministic randomness ───────────────────── */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(list: T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/* ─────────────────────────────────── event log ─────────────────────────────── */

/** A stand-in for the event store: fills in id, ts, device and v. */
export class Log {
  readonly events: LearnEvent[] = [];
  private counter = 0;
  constructor(private readonly device = 'device-a') {}

  append(news: NewEvent[], now: number): LearnEvent[] {
    const added = news.map((event) => {
      const id = `${String(this.counter++).padStart(8, '0')}-${this.device}`;
      return { ...event, id, ts: event.ts ?? now, device: this.device, v: 1 } as LearnEvent;
    });
    this.events.push(...added);
    return added;
  }
}

/** 2026-01-05 is a Monday. */
export const T0 = Date.UTC(2026, 0, 5, 9, 0, 0);

/* ─────────────────────────────────── content ───────────────────────────────── */

/**
 * Example sentences as uneven as the real packs': one with a commoner word, one with a rarer
 * word (so knowing the headword is not enough to read it), and every seventh word has none.
 */
function examplesFor(rank: number): Pick<LexEntry, 'examples'> {
  if (rank % 7 === 0) return {};
  const example = (other: number) => ({
    text: `w${rank} w${other}.`,
    en: `Sentence with ${rank} and ${other}.`,
    source: 'authored' as const,
  });
  return { examples: [example(Math.ceil(rank / 2)), example(rank + 40)] };
}

export function makeLexicon(lang: LangCode, size = 800): LexEntry[] {
  const entries: LexEntry[] = [];
  for (let rank = 1; rank <= size; rank++) {
    // Spread ranks so the list reaches into B1 territory without being huge.
    const spread = rank <= 300 ? rank : 300 + (rank - 300) * 6;
    entries.push({
      id: `lex:${lang}:w${rank}|noun`,
      lemma: `w${rank}`,
      pos: 'noun',
      rank: spread,
      b: rankToB(spread),
      glosses: [`word ${rank}`],
      ...examplesFor(rank),
    });
  }
  return entries;
}

const text = (t: string, en = t) => ({ text: t, en });

export interface FakePacks {
  lexicon: LexEntry[];
  grammar: GrammarPoint[];
  script: ScriptUnit[];
  sounds: SoundContrast[];
  chunks: Chunk[];
  tasks: TaskScenario[];
  culture: CultureNote[];
  slang: SlangEntry[];
  checkpoint: CheckpointPack;
}

export function makePacks(lang: LangCode, options: { words?: number } = {}): FakePacks {
  const country = LANGUAGES[lang].cultureCountries[0]!;
  const levels: Cefr[] = ['A1', 'A2', 'B1', 'B2'];

  const grammar: GrammarPoint[] = [];
  for (let i = 0; i < 8; i++) {
    grammar.push({
      id: `gram:${lang}:point-${i}`,
      title: `Point ${i}`,
      cefr: levels[Math.min(3, Math.floor(i / 3))]!,
      summary: `What point ${i} is for.`,
      explanation: `How point ${i} works.`,
      examples: [text('a'), text('b'), text('c')],
      commonErrors: [],
      prerequisites: i > 0 && i % 3 !== 0 ? [`gram:${lang}:point-${i - 1}`] : [],
      cues: [],
      drills: [],
    });
  }

  const script: ScriptUnit[] = [];
  if (LANGUAGES[lang].scriptBootstrap) {
    for (let i = 0; i < 30; i++) {
      script.push({
        id: `script:${lang}:u${i}`,
        symbol: `§${i}`,
        kind: 'letter',
        rom: `r${i}`,
        order: i + 1,
        group: `Group ${Math.floor(i / 5) + 1}`,
        examples: [text(`ex${i}`)],
        confusables: [],
      });
    }
  }

  const sounds: SoundContrast[] = [];
  for (let i = 0; i < 4; i++) {
    sounds.push({
      id: `sound:${lang}:contrast-${i}`,
      title: `contrast ${i}`,
      tip: 'Listen for the difference.',
      order: i + 1,
      pairs: [0, 1, 2, 3].map((p) => ({ a: text(`a${p}`), b: text(`b${p}`) })),
    });
  }

  const chunks: Chunk[] = [];
  for (let i = 0; i < 12; i++) {
    chunks.push({
      id: `chunk:${lang}:c${i}`,
      text: `chunk ${i}`,
      en: `phrase ${i}`,
      cefr: i < 6 ? 'A1' : 'A2',
      register: 'neutral',
      function: 'greeting',
    });
  }

  const tasks: TaskScenario[] = [];
  for (const cefr of levels) {
    for (let i = 0; i < 8; i++) {
      tasks.push({
        id: `task:${lang}:${cefr.toLowerCase()}-${i}`,
        title: `${cefr} task ${i}${i === 3 ? ' about football' : ''}`,
        cefr,
        canDo: 'I can do the thing.',
        setting: { country, place: 'A café', scene: 'You walk in.' },
        learnerRole: 'customer',
        tutorRole: 'server',
        goal: 'Get the thing.',
        successCriteria: ['Got the thing'],
        tutorFacts: [],
        usefulChunks: [],
        targetGrammar: i === 0 ? [`gram:${lang}:point-0`] : [],
        register: 'neutral',
        // From A2 one conversation in eight is personal; from B1 one is a discussion.
        ...(i === 6 && cefr !== 'A1' ? { kind: 'personal' as const } : {}),
        ...(i === 7 && (cefr === 'B1' || cefr === 'B2') ? { kind: 'discussion' as const } : {}),
        // Two of the eight can be played in other ways.
        ...(i === 1 || i === 6
          ? {
              variations: [
                { id: 'busy', twist: 'This time the café is full and there is a queue.' },
                {
                  id: 'closing',
                  twist: 'This time the café is about to close.',
                  goal: 'Get the thing before they close.',
                },
              ],
            }
          : {}),
      });
    }
  }

  const culture: CultureNote[] = [];
  for (let i = 0; i < 24; i++) {
    culture.push({
      id: `cult:${lang}:note-${i}`,
      kind: i % 4 === 0 ? 'food' : 'custom',
      title: `Note ${i}${i === 5 ? ' on football' : ''}`,
      en: 'A factual, sourced note about life where this language is spoken, in two sentences.',
      region: { country },
      minCefr: i < 12 ? 'A1' : i < 18 ? 'A2' : 'B1',
      keyTerms: [text('term')],
      sources: ['https://example.org/source'],
      asOf: '2026-11-01',
    });
  }

  const slang: SlangEntry[] = [];
  for (let i = 0; i < 6; i++) {
    slang.push({
      id: `slang:${lang}:s${i}`,
      term: `slang ${i}`,
      meaning: `meaning ${i}`,
      register: 'slang',
      offensiveness: (i % 4) as 0 | 1 | 2 | 3,
      regions: [country],
      usage: 'Among friends.',
      example: text('example'),
      sources: ['https://example.org/a', 'https://example.org/b'],
      asOf: '2026-11-01',
      reviewBy: '2027-11-01',
      minCefr: 'A2',
    });
  }

  const checkpoint: CheckpointPack = {
    pseudowords: Array.from({ length: 40 }, (_, i) => `pseudo${i}`),
    imitation: Array.from({ length: 24 }, (_, i) => ({
      text: `sentence ${i}`,
      en: `sentence ${i}`,
      cefr: levels[i % 4]!,
    })),
    prompts: Array.from({ length: 6 }, (_, i) => ({
      cefr: levels[i % 4]!,
      en: `Talk about ${i}.`,
    })),
  };

  return {
    lexicon: makeLexicon(lang, options.words ?? 800),
    grammar,
    script,
    sounds,
    chunks,
    tasks,
    culture,
    slang,
    checkpoint,
  };
}

export function fakeContent(packs: FakePacks): ContentRepo {
  return {
    lexicon: async () => packs.lexicon,
    grammar: async () => packs.grammar,
    script: async () => packs.script,
    sounds: async () => packs.sounds,
    chunks: async () => packs.chunks,
    tasks: async () => packs.tasks,
    culture: async () => packs.culture,
    slang: async () => packs.slang,
    checkpoint: async () => packs.checkpoint,
    images: async () => [],
    lookup: async () => [],
    search: async () => [],
  };
}

/* ───────────────────────────── a simulated learner ─────────────────────────── */

export interface SimOptions {
  lang: LangCode;
  seed: number;
  days: number;
  engine: LearningEngine;
  packs: FakePacks;
  hasModel?: boolean;
  canListen?: boolean;
  canSpeak?: boolean;
  /** Session length range in minutes. */
  session?: [number, number];
  /** Probability of skipping a day (never the first). */
  skip?: number;
  /** The learner's true ability, used to decide how they answer: fixed, or a function of study hours so far. */
  trueTheta?: number | ((studyHours: number) => number);
  /** Probability of getting a scheduled review right. */
  recall?: number;
  /**
   * If true, a review succeeds with the probability FSRS itself predicts for that item at that
   * moment — so a learner coming back from a break fails what they have forgotten.
   */
  recallFromMemory?: boolean;
  /**
   * How many of the most frequent words the learner knew before they started (0 for a true
   * beginner). They say "yes" to those in a checkpoint and never need to look them up.
   */
  outsideWords?: number;
  profile?: Profile;
  log?: Log;
  start?: number;
}

export interface SimDay {
  day: number;
  endOfDay: number;
  state: EngineState;
}

export interface SimResult {
  log: Log;
  plans: ActivityPlan[];
  /** Plans grouped per session. */
  sessions: ActivityPlan[][];
  days: SimDay[];
  final: EngineState;
  end: number;
}

function token(itemId: string, flags: { known?: boolean; isNew?: boolean } = {}): TextToken {
  return {
    surface: itemId.split(':')[2] ?? itemId,
    isWord: true,
    itemIds: [itemId],
    known: !!flags.known,
    isNew: !!flags.isNew,
    gloss: 'gloss',
  };
}

/** A text containing the plan's new and recycled items, plus some of the learner's tracked words. */
export function sentencesFor(
  plan: ActivityPlan,
  state: EngineState,
  rng: () => number,
  packs?: FakePacks,
  at = 0,
): Sentence[] {
  const tokens: TextToken[] = [];
  for (const id of plan.newItemIds)
    if (id.startsWith('lex:') || id.startsWith('chunk:')) tokens.push(token(id, { isNew: true }));
  for (const id of plan.reviewItemIds) tokens.push(token(id, { known: true }));
  const tracked = [...state.items.values()].filter((item) => item.kind === 'lex');
  for (let i = 0; i < 12 && tracked.length > 0; i++)
    tokens.push(token(tracked[Math.floor(rng() * tracked.length)]!.itemId, { known: true }));
  // Words the learner model assumes known without tracking them (a placed learner's vocabulary).
  if (packs) {
    const assumed = packs.lexicon.filter(
      (entry) => !state.items.has(entry.id) && isKnown(state, entry.id, entry.b, at),
    );
    for (let i = 0; i < 8 && assumed.length > 0; i++)
      tokens.push(token(assumed[Math.floor(rng() * assumed.length)]!.id, { known: true }));
  }
  return [{ text: tokens.map((t) => t.surface).join(' '), en: 'A sentence.', tokens }];
}

/** Play one plan the way a learner of the given true ability would, and return the events. */
export function playPlan(
  plan: ActivityPlan,
  state: EngineState,
  packs: FakePacks,
  rng: () => number,
  at: number,
  ms: number,
  learner: {
    theta: number;
    recall: number;
    canSpeak: boolean;
    canListen: boolean;
    recallFromMemory?: boolean;
    outsideWords?: number;
  },
): NewEvent[] {
  const events: NewEvent[] = [];
  const begin = at - ms;
  let tick = 0;
  const stampAt = (): number => begin + 100 * ++tick; // keep per-item events ordered within the activity
  const p = (b: number): number => logistic(ABILITY_SLOPE * (learner.theta - b));
  const measures = {
    tokens: 45,
    lexicalDiversity: 0.6,
    lexicalSophistication: 2,
    errorsPer100: 6,
    wordsPerMinute: 90,
    pauseRatio: 0.2,
  };
  const prodSkill: 'speaking' | 'writing' = learner.canSpeak ? 'speaking' : 'writing';

  switch (plan.kind) {
    case 'review': {
      const prompts: Array<{ prompt: 'cloze' | 'produce' | 'listen' | 'speak'; skill: Skill }> = [
        { prompt: 'cloze', skill: 'writing' },
        { prompt: 'produce', skill: 'writing' },
        { prompt: 'listen', skill: learner.canListen ? 'listening' : 'reading' },
        { prompt: 'speak', skill: learner.canSpeak ? 'speaking' : 'writing' },
      ];
      let i = 0;
      for (const itemId of [...plan.reviewItemIds, ...plan.newItemIds]) {
        const isNew = plan.newItemIds.includes(itemId);
        const held = state.items.get(itemId);
        const chance = isNew
          ? 0.6
          : learner.recallFromMemory && held && held.stability > 0
            ? retrievability(held.stability, (at - Math.max(held.memAt, held.freshAt)) / DAY_MS)
            : learner.recall;
        const correct = rng() < chance;
        const { prompt, skill } = prompts[i++ % prompts.length]!;
        events.push(
          ...record.review({
            state,
            itemId,
            prompt,
            skill,
            rating: record.grade({ correct }),
            ms: 4000,
            assisted: false,
            activityId: plan.id,
            now: stampAt(),
          }),
        );
      }
      events.push(...record.activityFinished({ plan, ms, completed: true, now: at }));
      break;
    }
    case 'script': {
      for (const unitId of [...(plan.seed.scriptIds ?? []), ...plan.reviewItemIds]) {
        for (const prompt of ['recognize', 'listen'] as const) {
          events.push(
            ...record.scriptTrial({
              state,
              unitId,
              prompt,
              correct: rng() < 0.85,
              ms: 2500,
              activityId: plan.id,
              now: stampAt(),
            }),
          );
        }
      }
      events.push(...record.activityFinished({ plan, ms, completed: true, now: at }));
      break;
    }
    case 'perception': {
      const trials = Array.from({ length: 20 }, () => ({ correct: rng() < 0.82, ms: 1500 }));
      events.push(
        ...record.perceptionFinished({ plan, state, trials, ms, completed: true, now: at }),
      );
      break;
    }
    case 'story':
    case 'culture': {
      const sentences = sentencesFor(plan, state, rng, packs, at);
      // Recycled words: tapped at random, or — for a learner answering from memory — when forgotten.
      const lookedUp = plan.reviewItemIds.filter((id) => {
        const held = state.items.get(id);
        if (!learner.recallFromMemory || !held || !(held.stability > 0)) return rng() < 0.08;
        const elapsed = (at - Math.max(held.memAt, held.freshAt)) / DAY_MS;
        return rng() > retrievability(held.stability, elapsed);
      });
      // An assumed-known word the learner in fact never learned gets tapped.
      const outside = learner.outsideWords ?? 0;
      for (const sentence of sentences) {
        for (const t of sentence.tokens) {
          const id = t.itemIds[0]!;
          if (state.items.has(id) || t.isNew || lookedUp.includes(id)) continue;
          const entry = packs.lexicon.find((e) => e.id === id);
          if (entry && entry.rank > outside) lookedUp.push(id);
        }
      }
      const answers = [0, 1, 2].map((i) => {
        const b = Math.max(0.2, plan.level + (i - 1) * 0.4);
        const skill: 'listening' | 'reading' =
          plan.skills[0] === 'listening' && i < 2 ? 'listening' : 'reading';
        return { skill, b, correct: rng() < 0.3 + 0.7 * p(b) };
      });
      events.push(
        ...record.storyFinished({
          plan,
          state,
          sentences,
          lookedUp,
          answers,
          mode: plan.skills[0] === 'listening' ? 'listen' : 'read',
          ms,
          completed: true,
          coverage: 0.96,
          lexicon: packs.lexicon,
          now: at,
        }),
      );
      break;
    }
    case 'speedread': {
      events.push(
        ...record.storyFinished({
          plan,
          state,
          sentences: sentencesFor(plan, state, rng),
          mode: 'read',
          ms,
          completed: true,
          coverage: 0.99,
          now: at,
        }),
      );
      break;
    }
    case 'retell':
    case 'shadow': {
      events.push(
        ...record.fluencyFinished({
          plan,
          state,
          sentences: sentencesFor(plan, state, rng),
          ms,
          completed: true,
          now: at,
        }),
      );
      break;
    }
    case 'task': {
      const task = packs.tasks.find((t) => t.id === plan.seed.taskId) ?? packs.tasks[0]!;
      const goalMet = rng() < p(cefrToB(task.cefr));
      const errors =
        rng() < 0.75
          ? Array.from({ length: 1 + Math.floor(rng() * 2) }, () => {
              const n = Math.floor(rng() * 40);
              return {
                said: `wrong ${n}`,
                corrected: `right ${n}`,
                note: 'A short note.',
                category: 'grammar' as const,
              };
            })
          : [];
      events.push(
        ...record.taskFinished({
          plan,
          state,
          task,
          debrief: {
            goalMet,
            errors,
            level: Math.max(0, learner.theta + (rng() - 0.5) * 0.8),
            confidence: 0.8,
          },
          skill: prodSkill,
          measures,
          tutorTokens: 80,
          learnerTokens: 45,
          ms,
          completed: true,
          now: at,
        }),
      );
      break;
    }
    case 'feedback': {
      for (const errorId of plan.seed.errorIds ?? []) {
        const error = state.errors.find((e) => e.id === errorId);
        if (!error) continue;
        events.push(
          ...record.feedbackRetry({
            state,
            error,
            move: 'prompt',
            correct: rng() < 0.8,
            ms: 6000,
            activityId: plan.id,
            now: stampAt(),
          }),
        );
      }
      events.push(...record.activityFinished({ plan, ms, completed: true, now: at }));
      break;
    }
    case 'checkpoint': {
      // Real words from across the frequency list. The learner says yes to what they hold in
      // memory, and to what they knew before they started; a few pseudowords slip through.
      const outside = learner.outsideWords ?? 0;
      const step = Math.max(1, Math.floor(packs.lexicon.length / 20));
      const sample = packs.lexicon.filter((_, i) => i % step === Math.floor(step / 3)).slice(0, 20);
      const vocab = [
        ...sample.map((entry) => {
          const held = state.items.get(entry.id);
          const remembered =
            !!held &&
            held.stability > 0 &&
            retrievability(held.stability, (at - held.memAt) / DAY_MS) > 0.5;
          return {
            real: true,
            rank: entry.rank,
            itemId: entry.id,
            yes: remembered || entry.rank <= outside,
          };
        }),
        ...Array.from({ length: 10 }, () => ({ real: false, yes: rng() < 0.05 })),
      ];
      const imitation = [0.5, 1.5, 2.5, 3.5].map((b) => ({
        b,
        score: Math.min(1, Math.max(0, p(b) + (rng() - 0.5) * 0.2)),
      }));
      events.push(
        ...record.checkpointFinished({
          plan,
          state,
          vocab,
          imitation: learner.canListen && learner.canSpeak ? imitation : [],
          production: { skill: prodSkill, level: learner.theta, confidence: 0.8, measures },
          ms,
          completed: true,
          now: at,
        }),
      );
      break;
    }
  }
  return events;
}

/** Run a learner through `days` days of sessions, always doing what nextActivity serves. */
export async function simulate(options: SimOptions): Promise<SimResult> {
  const { lang, engine, packs } = options;
  const rng = mulberry32(options.seed);
  const content = fakeContent(packs);
  const log = options.log ?? new Log();
  const profile = options.profile ?? emptyProfile();
  const hasModel = options.hasModel ?? true;
  const canListen = options.canListen ?? true;
  const canSpeak = options.canSpeak ?? true;
  const [minMinutes, maxMinutes] = options.session ?? [25, 45];
  const learner = {
    theta: typeof options.trueTheta === 'number' ? options.trueTheta : 0.8,
    recall: options.recall ?? 0.9,
    canSpeak,
    canListen,
    recallFromMemory: options.recallFromMemory ?? false,
    outsideWords: options.outsideWords ?? 0,
  };
  const start = options.start ?? T0;
  const dayStart = Math.floor(start / DAY_MS) * DAY_MS;

  const plans: ActivityPlan[] = [];
  const sessions: ActivityPlan[][] = [];
  const days: SimDay[] = [];

  for (let day = 0; day < options.days; day++) {
    const base = dayStart + day * DAY_MS;
    const studies = day === 0 || rng() >= (options.skip ?? 0);
    if (studies) {
      let now = base + 8 * HOUR_MS + Math.floor(rng() * 8 * HOUR_MS);
      const budget = minMinutes + rng() * (maxMinutes - minMinutes);
      let used = 0;
      let previous: ActivityPlan | undefined;
      const session: ActivityPlan[] = [];
      while (used < budget - 0.5) {
        const state = engine.reduce(lang, log.events, packs.lexicon, now);
        if (typeof options.trueTheta === 'function')
          learner.theta = options.trueTheta(state.fluency.studyMs / HOUR_MS);
        const plan = await engine.nextActivity({
          state,
          profile,
          content,
          now,
          hasModel,
          canListen,
          canSpeak,
          minutesLeft: budget - used,
          previous,
        });
        const ms = Math.round(plan.estMinutes * MINUTE_MS * (0.75 + 0.5 * rng()));
        now += ms;
        log.append(playPlan(plan, state, packs, rng, now, ms, learner), now);
        used += ms / MINUTE_MS;
        previous = plan;
        plans.push(plan);
        session.push(plan);
        now += 5000 + Math.floor(rng() * 15000);
      }
      sessions.push(session);
    }
    const endOfDay = base + DAY_MS - 1;
    days.push({ day, endOfDay, state: engine.reduce(lang, log.events, packs.lexicon, endOfDay) });
  }
  const end = dayStart + options.days * DAY_MS;
  return {
    log,
    plans,
    sessions,
    days,
    final: engine.reduce(lang, log.events, packs.lexicon, end),
    end,
  };
}

/* ───────────────────────────── hand-built events ───────────────────────────── */

/** Short builders for raw events, for tests that need exact control over the log. */
export const make = {
  intro: (lang: LangCode, itemId: string, source: ItemSource = 'story'): NewEvent => ({
    type: 'item.introduced',
    lang,
    itemId,
    source,
  }),
  review: (
    lang: LangCode,
    itemId: string,
    rating: 1 | 2 | 3 | 4 = 3,
    options: {
      assisted?: boolean;
      prompt?: 'cloze' | 'produce' | 'speak' | 'listen' | 'recognize' | 'read-aloud' | 'trace';
      skill?: Skill;
    } = {},
  ): NewEvent => ({
    type: 'item.review',
    lang,
    itemId,
    prompt: options.prompt ?? 'cloze',
    skill: options.skill ?? 'writing',
    rating,
    ms: 3000,
    assisted: options.assisted ?? false,
  }),
  encounter: (lang: LangCode, itemId: string, lookedUp = false): NewEvent => ({
    type: 'item.encounter',
    lang,
    itemId,
    mode: 'read',
    lookedUp,
  }),
  evidence: (
    lang: LangCode,
    skill: Skill,
    b: number,
    score: number,
    weight = 1,
    origin:
      | 'review'
      | 'comprehension'
      | 'task'
      | 'production'
      | 'checkpoint'
      | 'placement' = 'checkpoint',
  ): NewEvent => ({ type: 'ability.evidence', lang, skill, b, score, weight, origin }),
  activity: (
    lang: LangCode,
    kind: string,
    minutes: number,
    extra: {
      taskId?: string;
      variationId?: string;
      cultureId?: string;
      activityId?: string;
      completed?: boolean;
    } = {},
  ): NewEvent => {
    const strand =
      (KIND_STRANDS as Record<string, 'input' | 'output' | 'language' | 'fluency' | null>)[kind] ??
      'language';
    const event: NewEvent = {
      type: 'activity.completed',
      lang,
      activityId: extra.activityId ?? `${kind}-${Math.round(minutes * 1000)}`,
      kind,
      strand: strand ?? 'language',
      ms: Math.round(minutes * MINUTE_MS),
      completed: extra.completed ?? true,
    };
    if (extra.taskId) (event as { taskId?: string }).taskId = extra.taskId;
    if (extra.variationId) (event as { variationId?: string }).variationId = extra.variationId;
    if (extra.cultureId) (event as { cultureId?: string }).cultureId = extra.cultureId;
    return event;
  },
};

const KIND_STRANDS = {
  review: 'language',
  script: 'language',
  perception: 'language',
  story: 'input',
  culture: 'input',
  task: 'output',
  feedback: 'language',
  retell: 'fluency',
  shadow: 'fluency',
  speedread: 'fluency',
  checkpoint: null,
} as const;

/** A stable serialisation of a state, for equality checks that also compare Map order. */
export function serialise(state: EngineState): string {
  return JSON.stringify({ ...state, items: [...state.items.entries()] });
}

/**
 * A learner who met `words` frequency-ordered words at an even pace between `from` and `until`
 * and has reviewed each one on time, successfully, ever since — the memory states a diligent
 * learner would have at `until`. Returns the item ids.
 */
export function learnOnSchedule(
  log: Log,
  lang: LangCode,
  options: { words: number; firstRank?: number; from: number; until: number },
): string[] {
  const ids: string[] = [];
  const first = options.firstRank ?? 1;
  const span = Math.max(DAY_MS, options.until - options.from - DAY_MS);
  for (let i = 0; i < options.words; i++) {
    const id = `lex:${lang}:w${first + i}|noun`;
    ids.push(id);
    const met = options.from + Math.floor((span * i) / options.words);
    log.append([make.intro(lang, id, 'story')], met);
    let at = met + 10 * MINUTE_MS;
    let memory: MemoryState | null = null;
    let last = at;
    while (at <= options.until) {
      log.append([make.review(lang, id, 3)], at);
      memory = reviewMemory(memory, at - last, 3);
      last = at;
      at = last + Math.round(intervalDays(memory.stability, 0.9) * DAY_MS);
    }
  }
  return ids;
}
