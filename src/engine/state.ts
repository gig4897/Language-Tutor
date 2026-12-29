/**
 * The engine's own view of learner state. It is a superset of the contract's LearnerState:
 * every extra field is plain data, so the state survives structured cloning, and every reader
 * falls back gracefully when handed a bare LearnerState built elsewhere.
 */
import type {
  AbilityEstimate,
  ItemState,
  LearnerError,
  LearnerState,
  Rating,
  Skill,
  Strand,
} from '@/contracts/learner';
import { STRANDS } from '@/contracts/learner';
import { LANGUAGES } from '@/contracts/languages';
import { receptiveAbility } from './ability';
import { emptyLexicalRecord, type LexicalRecord } from './vocabulary';
import {
  BOOTSTRAP_MS,
  BOOTSTRAP_TAPER_MS,
  DESIRED_RETENTION,
  LANGUAGE_CAP,
  LANGUAGE_CAP_BOOTSTRAP,
  STRAND_TARGETS,
  STRAND_TARGETS_BOOTSTRAP_LATIN,
  STRAND_TARGETS_BOOTSTRAP_SCRIPT,
} from './params';
import type { LangCode } from '@/contracts/languages';

export interface EngineItem extends ItemState {
  /** When the FSRS memory state was last updated (the last review); 0 if never reviewed. */
  memAt: number;
  /**
   * When the item was last met successfully: reviewed, or read / heard in input without a
   * lookup. Retrievability is counted from here. Only a review changes stability or `memAt`.
   */
  freshAt: number;
  /** Rating of the last review; 0 if never reviewed. */
  lastRating: Rating | 0;
  /** Number of reviews so far. */
  reviews: number;
  /** Unassisted successful reviews of any prompt kind (recalls counts recall-type prompts only). */
  successes: number;
  /** Spaced-meeting credits towards "known" (rule 3). */
  credits: number;
  lastCreditAt: number;
  /** Negative evidence (failed review or lookup) not yet cleared by an unassisted success. */
  doubt: boolean;
  /** The last review was a failure. */
  failedLast: boolean;
  /** The item has reached "known" at some point. */
  everKnown: boolean;
  /**
   * Scored recall: the latest retention test of this item was passed without help. This is
   * what counts towards the score, and it changes only when the item is tested again.
   */
  held: boolean;
  /** The item has been held at some point (so a failed test since is a lapse). */
  everHeld: boolean;
  /** An item.introduced event was seen (as opposed to an item created implicitly by a review or encounter). */
  explicit: boolean;
  /** Encounters in input have postponed the next review until at least this time. */
  deferUntil: number;
  /** Time of the latest lookup; 0 if none. */
  lookupAt: number;
}

export interface EngineError extends LearnerError {
  skill: 'speaking' | 'writing';
  activityId?: string;
}

export interface RecentActivity {
  activityId: string;
  kind: string;
  strand: Strand;
  ts: number;
  ms: number;
  completed: boolean;
  taskId?: string;
  /** The variation of the task that was played (absent: the base scenario). */
  variationId?: string;
  cultureId?: string;
}

export interface EngineExtras {
  /** Desired retention in force (0.90, or 0.85 under the review-load rule). */
  retention: number;
  /** The most recent activities, oldest first. */
  recent: RecentActivity[];
  /** Active ms per activity kind over the trailing 7 days, and their total (checkpoints excluded). */
  kindMs: Record<string, number>;
  windowMs: number;
  /** Number of activities per kind over the whole log. */
  kindCount: Record<string, number>;
  /** Strand targets and the language-focused cap in force (they differ in the first ~10 hours). */
  targets: Record<Strand, number>;
  languageCap: number;
  bootstrap: boolean;
  /** Self-reported starting level for this language, if any. */
  startedLevel: string | null;
  /** Number of checkpoints taken. */
  checkpoints: number;
  timeZone: string;
  /** The `now` the state was computed for. */
  asOf: number;
  /**
   * What the learner can demonstrably recall, and the level it adds to each skill: the scored
   * state of their reviews. `state.abilities` already includes `lexical.gain`.
   */
  lexical: LexicalRecord;
  /**
   * Level of the vocabulary the learner has outside our records — set by placement, corrected
   * by lookups and by texts read without them. It decides which untracked words `isKnown`
   * credits, and what one more held word is worth. It is not a skill.
   */
  vocabulary: AbilityEstimate;
}

export interface EngineState extends LearnerState {
  items: Map<string, EngineItem>;
  errors: EngineError[];
  engine: EngineExtras;
}

/**
 * Strand targets and the language-focused cap in force at a given amount of study time. The
 * first ~10 hours of a beginner allow more language-focused work (rule 1); that allowance fades
 * out over the last BOOTSTRAP_TAPER_MS so there is no cliff at the end.
 */
export function strandTargets(
  lang: LangCode,
  studyMs: number,
  placed = false,
): { targets: Record<Strand, number>; cap: number; bootstrap: boolean } {
  const bootstrap = studyMs < BOOTSTRAP_MS;
  // A learner who placed themselves above "new" has no script-and-sounds bootstrap to do.
  if (!bootstrap || placed) return { targets: STRAND_TARGETS, cap: LANGUAGE_CAP, bootstrap };
  const early = LANGUAGES[lang].scriptBootstrap
    ? STRAND_TARGETS_BOOTSTRAP_SCRIPT
    : STRAND_TARGETS_BOOTSTRAP_LATIN;
  const f = Math.min(1, (BOOTSTRAP_MS - studyMs) / BOOTSTRAP_TAPER_MS);
  const targets = {} as Record<Strand, number>;
  for (const strand of STRANDS)
    targets[strand] = STRAND_TARGETS[strand] + f * (early[strand] - STRAND_TARGETS[strand]);
  return { targets, cap: LANGUAGE_CAP + f * (LANGUAGE_CAP_BOOTSTRAP - LANGUAGE_CAP), bootstrap };
}

/** The engine extras of a state, rebuilt from the contract fields if the state was not made by this engine. */
const fallbackExtras = new WeakMap<LearnerState, EngineExtras>();

export function extrasOf(state: LearnerState): EngineExtras {
  const own = (state as Partial<EngineState>).engine;
  if (own && typeof own === 'object' && Array.isArray(own.recent) && own.vocabulary) return own;
  const cached = fallbackExtras.get(state);
  if (cached) return cached;
  const built = buildExtras(state);
  fallbackExtras.set(state, built);
  return built;
}

function buildExtras(state: LearnerState): EngineExtras {
  const { targets, cap, bootstrap } = strandTargets(state.lang, state.fluency.studyMs);
  let windowMs = 0;
  for (const strand of STRANDS) windowMs += state.strands.ms[strand] ?? 0;
  let asOf = 0;
  for (const item of state.items.values()) if (item.lastSeenAt > asOf) asOf = item.lastSeenAt;
  return {
    retention: DESIRED_RETENTION,
    recent: [],
    kindMs: {},
    windowMs,
    kindCount: {},
    targets,
    languageCap: cap,
    bootstrap,
    startedLevel: null,
    checkpoints: state.lastCheckpointAtStudyMs > 0 ? 1 : 0,
    timeZone: 'UTC',
    asOf,
    lexical: emptyLexicalRecord(),
    // Without a vocabulary estimate of its own, fall back on receptive ability.
    vocabulary: { ...receptiveAbility(state.abilities), n: 0, updatedAt: 0 },
  };
}

/** Read an item with the engine's extra fields, tolerating a bare ItemState. */
export function engineItem(item: ItemState): EngineItem {
  const it = item as Partial<EngineItem> & ItemState;
  if (typeof it.memAt === 'number') return it as EngineItem;
  const hasMemory = item.stability > 0;
  return {
    ...item,
    memAt: hasMemory ? item.lastSeenAt : 0,
    freshAt: hasMemory ? item.lastSeenAt : 0,
    lastRating: hasMemory ? 3 : 0,
    reviews: hasMemory ? Math.max(1, item.recalls + item.lapses) : 0,
    successes: item.recalls,
    credits: item.encounters,
    lastCreditAt: item.lastSeenAt,
    doubt: item.stage === 'lapsed',
    failedLast: item.stage === 'lapsed',
    everKnown: item.stage === 'known' || item.stage === 'lapsed',
    held: item.recalls > 0 && item.stage !== 'lapsed',
    everHeld: item.recalls > 0,
    explicit: true,
    deferUntil: 0,
    lookupAt: 0,
  };
}
