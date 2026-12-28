/**
 * The learner model.
 *
 * SOURCE OF TRUTH: an append-only log of LearnEvents. Everything else — per-item memory state,
 * abilities, the fluency score, strand balance — is DERIVED by replaying events through pure
 * reducers in src/engine. That makes cross-device sync a set union of events (no conflicts) and
 * keeps scoring deterministic and independent of whichever LLM the learner plugged in.
 */
import type { Cefr, LangCode } from './languages';

/** The four skills, each with its own ability estimate. */
export const SKILLS = ['listening', 'speaking', 'reading', 'writing'] as const;
export type Skill = (typeof SKILLS)[number];

/** Nation's four strands. Time is balanced across them over a rolling 7 days. */
export const STRANDS = ['input', 'output', 'language', 'fluency'] as const;
export type Strand = (typeof STRANDS)[number];

export type ItemKind = 'lex' | 'gram' | 'script' | 'sound' | 'chunk' | 'slang';

/** Where the learner first met an item. Real-world encounters are first-class. */
export type ItemSource =
  | 'frequency' // chosen by the engine from the frequency list
  | 'story' // met in generated input
  | 'task' // needed during an output task
  | 'error' // surfaced from one of the learner's own mistakes
  | 'lookup' // the learner looked it up in the dictionary
  | 'lens-text' // read with the camera
  | 'lens-object' // identified with the camera
  | 'culture' // key term of a culture note
  | 'slang' // from the vetted slang store
  | 'script'; // script/sound bootstrap

/** How a retrieval was prompted. Recall-type prompts are weighted more than recognition. */
export type PromptKind =
  | 'cloze' // fill the gap in a sentence (typed)
  | 'produce' // English → target language (typed)
  | 'speak' // say it aloud
  | 'listen' // hear it → meaning
  | 'recognize' // see it → meaning (used for first exposures and script only)
  | 'read-aloud'
  | 'trace'; // script: write/trace the symbol

/** FSRS grades. */
export type Rating = 1 | 2 | 3 | 4; // again · hard · good · easy

/**
 * A self-contained description of an item that is not (or may not be) in the shipped packs —
 * e.g. a word captured with the camera. Stored in the event so every device can show it.
 */
export interface ItemSnapshot {
  text: string;
  rom?: string;
  en: string;
  pos?: string;
  /** Frequency rank if known; otherwise difficulty is estimated. */
  rank?: number;
  note?: string;
}

/* ───────────────────────────────── events ────────────────────────────────── */

export interface EventBase {
  /** UUID (v4 or v7), generated on the device. Globally unique; the idempotency key for sync. */
  id: string;
  /** Client wall-clock time, ms since epoch. Replay order is (ts, id). */
  ts: number;
  /** Stable random id of the device/browser profile that produced the event. */
  device: string;
  /** Language the event belongs to; null for account-level events. */
  lang: LangCode | null;
  /** Schema version of the payload. */
  v: 1;
}

/** Account-level or per-language preference. Last write (by ts) wins per key. */
export interface ProfileSetEvent extends EventBase {
  type: 'profile.set';
  key: ProfileKey;
  value: unknown;
}
export type ProfileKey =
  | 'activeLang' // LangCode
  | 'reason' // free text: why the learner is learning (their "future self")
  | 'interests' // string[] of topic tags
  | 'weeklyGoalDays' // 3..7
  | 'startedLevel' // per language: 'new' | Cefr (self-report at onboarding)
  | 'a11y'; // accessibility preferences object (synced so they follow the learner)

/** An item entered the learner's world. */
export interface ItemIntroducedEvent extends EventBase {
  type: 'item.introduced';
  itemId: string;
  source: ItemSource;
  snapshot?: ItemSnapshot;
}

/**
 * The learner met an item in meaningful input without being tested on it. A lookup while
 * reading counts as evidence the item is NOT yet known (implicit testing).
 */
export interface ItemEncounterEvent extends EventBase {
  type: 'item.encounter';
  itemId: string;
  mode: 'read' | 'listen';
  /** True if the learner tapped the word for a gloss. */
  lookedUp: boolean;
  activityId?: string;
}

/**
 * A deliberate retrieval attempt, graded. Drives FSRS scheduling, and is scored: a recall that
 * comes a real gap after the item was last met is a retention test. Passing one makes the item
 * "held" (it counts once towards the learner's level, however often it is passed again);
 * failing one on a held item makes it "lapsed" until it is passed again.
 */
export interface ItemReviewEvent extends EventBase {
  type: 'item.review';
  itemId: string;
  prompt: PromptKind;
  skill: Skill;
  rating: Rating;
  /** Response time in ms. */
  ms: number;
  /** True if a hint, gloss or romanisation reveal was used — a success then counts for nothing. */
  assisted: boolean;
  /**
   * True when the learner judged the answer themself ("compare and say how it went") instead
   * of it being checked. A self-checked answer can lose a held item or win a lapsed one back,
   * but cannot make an item held for the first time: only a checked answer adds to the score.
   */
  selfChecked?: boolean;
  activityId?: string;
}

/**
 * Evidence about ABILITY: an unassisted first attempt at something of known difficulty.
 * `score` is 0..1 (binary items are 0 or 1; rubric-scored production is fractional).
 */
export interface AbilityEvidenceEvent extends EventBase {
  type: 'ability.evidence';
  skill: Skill;
  /** Difficulty of what was attempted, on the ability scale (A1 = 1 … C2 = 6). */
  b: number;
  score: number;
  /** Relative weight of this observation. */
  weight: number;
  origin: 'review' | 'comprehension' | 'task' | 'production' | 'checkpoint' | 'placement';
  itemId?: string;
  activityId?: string;
}

/** Objective measures of a stretch of free production (speaking or writing). */
export interface ProductionMeasures {
  tokens: number;
  /** Distinct lemmas / tokens, length-corrected (e.g. MTLD or root TTR). */
  lexicalDiversity: number;
  /** Mean frequency-rank band of the content words used. */
  lexicalSophistication: number;
  errorsPer100: number;
  /** Speaking only. */
  wordsPerMinute?: number;
  /** Speaking only: share of time spent in pauses > 250 ms. */
  pauseRatio?: number;
}

export interface ProductionScoredEvent extends EventBase {
  type: 'production.scored';
  skill: 'speaking' | 'writing';
  /** Rubric level on the ability scale (two-pass, CEFR-anchored), e.g. 2.4. */
  level: number;
  /** Graders' agreement 0..1; low agreement lowers the weight. */
  confidence: number;
  measures: ProductionMeasures;
  taskId?: string;
  activityId?: string;
}

/** One of the learner's own errors, kept so it can be prompted for and retried later. */
export interface ErrorLoggedEvent extends EventBase {
  type: 'error.logged';
  /** What the learner wrote or said. */
  said: string;
  /** The corrected form. */
  corrected: string;
  /** Short English note (≤ 2 sentences). */
  note: string;
  category: 'vocabulary' | 'grammar' | 'word-order' | 'agreement' | 'spelling' | 'pronunciation' | 'register' | 'other';
  /** Grammar point or lexical item this error maps to, when it can be matched. */
  itemId?: string;
  skill: 'speaking' | 'writing';
  activityId?: string;
}

/** An activity finished (or was left). Drives strand balance and time-on-task. */
export interface ActivityCompletedEvent extends EventBase {
  type: 'activity.completed';
  activityId: string;
  kind: string; // ActivityKind — kept as string so old logs survive new kinds
  /** null for activities outside the four strands (in old logs: checkpoints). */
  strand: Strand | null;
  /** Active time in ms (idle time excluded). */
  ms: number;
  completed: boolean;
  /** Tokens the tutor produced vs. the learner (output tasks). */
  tutorTokens?: number;
  learnerTokens?: number;
  /** Coverage actually achieved for input texts (0..1). */
  coverage?: number;
  taskId?: string;
  /** The variation of the task that was played, if any. */
  variationId?: string;
  cultureId?: string;
  /** Whether a task's goal was achieved. */
  goalMet?: boolean;
}

/** Something captured with the camera. The items themselves arrive as item.introduced events. */
export interface LensCapturedEvent extends EventBase {
  type: 'lens.captured';
  mode: 'text' | 'object';
  itemIds: string[];
}

/** Result of the periodic calibration check (≈ every 5 study hours). */
export interface CheckpointCompletedEvent extends EventBase {
  type: 'checkpoint.completed';
  /** Estimated vocabulary size from the yes/no test, corrected for false alarms. */
  vocabEstimate: number;
  falseAlarmRate: number;
  /** Elicited-imitation mean score 0..1. */
  imitation?: number;
  /** Study time on the clock when it was taken, ms. */
  atStudyMs: number;
}

export type LearnEvent =
  | ProfileSetEvent
  | ItemIntroducedEvent
  | ItemEncounterEvent
  | ItemReviewEvent
  | AbilityEvidenceEvent
  | ProductionScoredEvent
  | ErrorLoggedEvent
  | ActivityCompletedEvent
  | LensCapturedEvent
  | CheckpointCompletedEvent;

export type LearnEventType = LearnEvent['type'];

/** Helper for constructing events: everything except the envelope fields the store fills in. */
export type NewEvent<E extends LearnEvent = LearnEvent> = E extends LearnEvent
  ? Omit<E, 'id' | 'ts' | 'device' | 'v'> & { ts?: number }
  : never;

/* ───────────────────────────── derived state ─────────────────────────────── */

export type ItemStage =
  | 'introduced' // met, not yet recalled
  | 'learning' // being scheduled, not yet stable
  | 'known' // ≥ ~10 spaced encounters incl. successful recall, stable memory
  | 'lapsed'; // was known, recently failed

export interface ItemState {
  itemId: string;
  kind: ItemKind;
  lang: LangCode;
  source: ItemSource;
  stage: ItemStage;
  introducedAt: number;
  /** Total meaningful encounters (input + reviews). */
  encounters: number;
  /** Successful unassisted recalls. */
  recalls: number;
  lapses: number;
  lookups: number;
  lastSeenAt: number;
  /** FSRS memory state. */
  stability: number;
  difficulty: number;
  /** When the next review is due (ms epoch). */
  dueAt: number;
  /** Difficulty on the ability scale. */
  b: number;
  snapshot?: ItemSnapshot;
}

export interface AbilityEstimate {
  /** Ability on the CEFR-anchored scale: 1.0 = A1 achieved … 6.0 = C2. */
  theta: number;
  /** Uncertainty (standard deviation). Shrinks with evidence, widens with inactivity. */
  sigma: number;
  /** Number of weighted observations so far. */
  n: number;
  updatedAt: number;
}

export interface FluencyPoint {
  /** Day bucket, YYYY-MM-DD in the learner's local time. */
  day: string;
  /** Headline score 0–600 (100 per CEFR level) as of the end of this day. */
  score: number;
  /** Lower / upper confidence band. */
  lo: number;
  hi: number;
  /** Active study time on this day, ms (0 on days away — the history has a point for EVERY day). */
  studyMs?: number;
  /**
   * True when the learner was scored on this day (an answer, a recall, a conversation, a piece
   * of production). On every other day the estimate is carried forward unchanged: fluency is
   * measured from what the learner does, never from the calendar.
   */
  measured?: boolean;
}

export interface FluencySummary {
  score: number;
  lo: number;
  hi: number;
  /** Highest score so far. */
  peak: number;
  /** When the learner last studied (ms epoch). */
  lastStudiedAt?: number;
  /**
   * When the learner was last SCORED (ms epoch). The estimate has not moved since then, however
   * long ago that was: time away is never turned into a loss. A setback shows only when the
   * learner comes back and their answers are worse than before.
   */
  lastMeasuredAt?: number;
  /** CEFR level the score falls in, and progress (0..1) through that level. */
  cefr: Cefr | 'pre-A1';
  levelProgress: number;
  bySkill: Record<Skill, AbilityEstimate>;
  history: FluencyPoint[];
  /** Words with solid evidence of being known. */
  wordsKnown: number;
  /** Estimated total vocabulary size (from the learner's scored answers), with a range. */
  vocabEstimate: { value: number; lo: number; hi: number } | null;
  /** Total active study time, ms. */
  studyMs: number;
  /** Estimated study hours to the next CEFR level at the learner's own recent rate. */
  hoursToNext: { lo: number; hi: number } | null;
}

export interface StrandBalance {
  /** Active ms per strand over the trailing 7 days. */
  ms: Record<Strand, number>;
  /** Share 0..1 per strand. */
  share: Record<Strand, number>;
  /** The strand furthest below its target share — what the stream should serve next. */
  mostNeeded: Strand;
  /** Target share per strand right now (0.25 each, with the early-hours allowance for study). */
  target?: Record<Strand, number>;
}

export interface WeekProgress {
  /** Days studied in the current local week (Mon–Sun), 0..7. */
  daysThisWeek: number;
  goalDays: number;
  /** Local dates studied this week. */
  days: string[];
}

export interface LearnerError {
  id: string; // event id
  ts: number;
  said: string;
  corrected: string;
  note: string;
  category: ErrorLoggedEvent['category'];
  itemId?: string;
  /** Times this error has been successfully self-repaired since. */
  repaired: number;
  activityId?: string;
  skill?: 'speaking' | 'writing';
}

/** Everything the UI and the stream need for one language, derived from the event log. */
export interface LearnerState {
  lang: LangCode;
  items: Map<string, ItemState>;
  abilities: Record<Skill, AbilityEstimate>;
  fluency: FluencySummary;
  strands: StrandBalance;
  week: WeekProgress;
  errors: LearnerError[];
  /** Task / culture ids already used, with when — to avoid repeats and enable task repetition. */
  seenTasks: Record<string, number>;
  /** Task variations already played, keyed `<taskId>#<variationId>` (base scenario: `<taskId>#`), with when. */
  seenVariations?: Record<string, number>;
  seenCulture: Record<string, number>;
  /** Study ms at the last checkpoint in an old log. Checkpoints are no longer planned. */
  lastCheckpointAtStudyMs: number;
  /** Can-do milestones: tasks whose goal the learner has achieved, with the first date. */
  canDo?: Array<{ taskId: string; achievedAt: number }>;
  /** Count of events folded in (for cache invalidation). */
  eventCount: number;
}

export interface Profile {
  activeLang: LangCode | null;
  reason: string;
  interests: string[];
  weeklyGoalDays: number;
  startedLevel: Partial<Record<LangCode, 'new' | Cefr>>;
  a11y: A11yPrefs;
}

/** The only settings the app has besides "which model" and "which language". */
export interface A11yPrefs {
  textScale: 1 | 1.15 | 1.3 | 1.5;
  /** 'system' follows prefers-reduced-motion. */
  motion: 'system' | 'reduced';
  contrast: 'system' | 'high';
  theme: 'system' | 'light' | 'dark';
  /** Dyslexia-friendly letter/word spacing. */
  readableSpacing: boolean;
  /** Speech rate multiplier for tutor audio. */
  speechRate: 0.75 | 0.9 | 1;
  /** Always show romanisation (overrides fading) — for learners who need it. */
  alwaysRomanize: boolean;
  /** Never require the microphone; speaking tasks accept typing. */
  noMic: boolean;
  /** Never require audio; listening tasks show text. */
  noAudio: boolean;
  /** Show captions/transcripts for all tutor audio. */
  captions: boolean;
}

export const DEFAULT_A11Y: A11yPrefs = {
  textScale: 1,
  motion: 'system',
  contrast: 'system',
  theme: 'system',
  readableSpacing: false,
  speechRate: 1,
  alwaysRomanize: false,
  noMic: false,
  noAudio: false,
  captions: true,
};
