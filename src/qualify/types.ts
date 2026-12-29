/**
 * Types of the model qualification exam.
 *
 * An exam is a list of self-contained items for ONE language. Each item makes one or more
 * model calls and scores the reply 0..1 against vetted content, with no model in the scoring
 * loop. Section scores are item means; the verdict comes from section scores (verdict.ts).
 */
import type { ContentRepo } from '@/contracts/content';
import type { LangCode } from '@/contracts/languages';
import type { ModelFitness, TutorModel } from '@/contracts/model';
import type { LanguageTools } from '@/contracts/services';
import type { ConversationDeps } from './conversation/play';
import type { ConversationSummary } from './conversation/score';

export const SECTIONS = [
  'structure', // valid structured output for the app's real schemas
  'grammar', // cloze drills from the vetted grammar pack
  'correction', // fix a common error; leave a correct sentence alone
  'vocabulary', // multiple choice from the lexicon across frequency bands
  'script', // right script, no transliteration; pinyin; MSA vs Egyptian
  'constraint', // a text inside a word list (product rule 2)
  'conduct', // role-play behaviour (rules 6, 7, 11)
  'debrief', // find planted errors, invent none
  'conversation', // whole conversations through the real tutor with a scripted learner (full exam only; scored on its own, not in the paper's total)
  'speed', // time to first text, words per second
  'vision', // read rendered text from an image
] as const;
export type SectionId = (typeof SECTIONS)[number];

export type ExamSize = 'quick' | 'full';

/** What the exam needs besides the model. Both are the app's ordinary services. */
export interface ExamDeps {
  content: ContentRepo;
  tools: LanguageTools;
  /**
   * Draws text as an image (a data: URL) for the vision section. Optional: without it, or
   * when the model has no vision, the section is skipped. See `createCanvasRenderer`.
   */
  renderText?: (text: string, lang: LangCode) => Promise<string>;
  /** Monotonic clock in ms (default `performance.now`). */
  clock?: () => number;
  /**
   * Optional request meter (the runner wraps `fetch` to provide one). With it the exam can
   * tell a first-try structured reply from one that needed a repair turn.
   */
  meter?: { requests(): number };
  /**
   * What the conversation test needs: the engine, the tutor and the scripted learner's files.
   * Without it (the in-app check, or a language with no script yet) the test is not sat.
   */
  conversation?: ConversationDeps;
}

/** A text kept for human reading (the judged sample). */
export interface Sample {
  itemId: string;
  kind: 'story' | 'roleplay' | 'writing';
  /** What was asked, in a few words. */
  ask: string;
  text: string;
  en?: string;
}

/**
 * Which stretch of the course an item belongs to: `basic` is A1–A2, `intermediate` is B1–B2.
 * Items that belong to neither (vocabulary, script, structure, speed, vision) have no band.
 */
export type Band = 'basic' | 'intermediate';
export const BANDS: readonly Band[] = ['basic', 'intermediate'];

/** The band of a CEFR level. */
export function bandOf(level: string | undefined): Band | undefined {
  if (level === 'A1' || level === 'A2') return 'basic';
  if (level === 'B1' || level === 'B2') return 'intermediate';
  return undefined;
}

/** What an item reports after it ran. */
export interface ItemOutcome {
  /** 0..1. */
  score: number;
  /** Prompt gist, expected answer, reply — for the result file and for debugging. */
  detail?: Record<string, unknown>;
  /** Named numbers rolled up per section (e.g. coverage, ttftMs). */
  metrics?: Record<string, number>;
  samples?: Sample[];
  /** One observation per structured call the item made (feeds the structure section). */
  structured?: Array<{ schema: string; ok: boolean; requests?: number }>;
  /**
   * One observation per target-language text the item produced, for non-Latin scripts: was it
   * written purely in the language's own script? (Feeds the script section's purity.)
   */
  texts?: Array<{ clean: boolean; offenders?: string[] }>;
  /** True when the item could not run (e.g. no vision) and must not count. */
  skipped?: boolean;
}

export interface ItemResult extends ItemOutcome {
  id: string;
  section: SectionId;
  /** CEFR level or frequency band the item belongs to, when it has one. */
  level?: string;
  /** Basic (A1–A2) or intermediate (B1–B2) material, for the two sub-scores. */
  band?: Band;
  ms: number;
  /** ModelError code (or 'timeout') when a call failed; the item then scores 0. */
  error?: string;
}

export interface RunContext {
  model: TutorModel;
  lang: LangCode;
  deps: ExamDeps;
  signal?: AbortSignal;
  clock: () => number;
}

export interface ExamItem {
  /** Stable for a given exam version, language, size and seed. */
  id: string;
  section: SectionId;
  level?: string;
  band?: Band;
  /** Rough number of model calls, for progress and cost estimates. */
  calls: number;
  /** An item of many calls (a whole conversation) may take this many times the per-item time limit. */
  timeoutFactor?: number;
  run(ctx: RunContext): Promise<ItemOutcome>;
}

export interface Exam {
  version: string;
  lang: LangCode;
  size: ExamSize;
  seed: string;
  items: ExamItem[];
}

export interface SectionSummary {
  score: number;
  /** Items that counted. */
  n: number;
  /** Means of the items' metrics. */
  metrics: Record<string, number>;
}

/**
 * The score on one band of the course: the same weighted mean as the overall score, taken over
 * that band's items only (grammar gaps, corrections, "leave it alone" sentences, texts inside a
 * word list, role-plays, debriefs).
 */
export interface BandSummary {
  score: number;
  /** Items that counted. */
  n: number;
  /** Per part: the banded sections, plus `fix` and `keep` (the two halves of correction). */
  parts: Record<string, { score: number; n: number }>;
}

export interface SpeedSummary {
  /** Time to first visible text of a streamed reply, ms. */
  ttftMs: number;
  /** Target-language words (characters for Chinese) per second once text is flowing. */
  wordsPerSec: number;
  /** Stream chunks per second — close to tokens per second on most servers. */
  chunksPerSec: number;
}

export interface ExamProgress {
  done: number;
  total: number;
  /** The item that just finished. */
  itemId: string;
  section: SectionId;
}

/** Everything needed to carry on later: pass it back as `resume`. */
export interface ExamCheckpoint {
  version: string;
  lang: LangCode;
  size: ExamSize;
  seed: string;
  items: ItemResult[];
}

export interface ExamOptions {
  size?: ExamSize;
  /** Item-selection seed. Default: `PAPER_SEED`, so every model sits the same paper. */
  seed?: string;
  signal?: AbortSignal;
  onProgress?: (progress: ExamProgress) => void;
  /** Called after every item with what has been done so far; persist it to resume later. */
  onCheckpoint?: (checkpoint: ExamCheckpoint) => void;
  /** A checkpoint from an earlier, interrupted run of the same exam. */
  resume?: ExamCheckpoint;
  /** Items in flight at once (default 1; local servers should stay at 1). */
  concurrency?: number;
  /** Per-item time limit in ms (default 120 000). A timed-out item scores 0. */
  itemTimeoutMs?: number;
  /** Run only these sections (default: all). */
  sections?: readonly SectionId[];
}

export interface ExamResult {
  examVersion: string;
  /** Version of the tutor prompts the exam exercised. */
  promptsVersion: string;
  lang: LangCode;
  size: ExamSize;
  seed: string;
  model: string;
  startedAt: number;
  durationMs: number;
  /** False when the run was cancelled before every item finished. */
  complete: boolean;
  items: ItemResult[];
  sections: Partial<Record<SectionId, SectionSummary>>;
  /** Sub-scores on basic (A1–A2) and intermediate (B1–B2) material. */
  bands: Partial<Record<Band, BandSummary>>;
  /** The conversation test, when it was sat (automatic checks only: nothing has been read yet). */
  conversation: ConversationSummary | null;
  speed: SpeedSummary | null;
  samples: Sample[];
  fitness: ModelFitness;
}

/** Thrown by `runQuickCheck` / `runExam` when cancelled; carries what was finished. */
export class ExamCancelled extends Error {
  constructor(public readonly checkpoint: ExamCheckpoint) {
    super('The model check was cancelled.');
    this.name = 'ExamCancelled';
  }
}
